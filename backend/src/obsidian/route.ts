import { createHash } from 'crypto';
import express, { Request, RequestHandler, Response, Router } from 'express';
import { attachmentFailure } from '../attachments/failures';
import { uploadPipeline } from '../attachments/pipeline';
import { receiveRawImage } from '../attachments/receive';
import { AttachmentError } from '../attachments/repository';
import { attachmentRepository } from '../attachments/runtime';
import { getUploadsDir } from '../config/uploads';
import logger from '../config/logger';
import { AppError, NotFoundError, ServiceUnavailableError } from '../errors/AppError';
import { openCanonical } from '../media/files';
import { BusyError, createTurns } from '../mcp/turns';
import { codedError } from '../middleware/errorHandler';
import { limitsFor, obsidianLimiter } from '../middleware/rateLimiter';
import { validate, validateParams } from '../middleware/validate';
import { holderOf, KeyHolder, noteUse } from '../readKeys/service';
import * as schema from '../validation/schemas/obsidian.schema';
import { idParams, vaultImageParams } from '../validation/schemas/operations.schema';
import { placeVaultImage, reserveVaultImage, startVaultImage } from './images';
import { findVaultImage, keyGone, listVault, readVaultNotes } from './read';
import { changeVaultNote, createVaultNote, trashVaultNote, vaultFolder } from './write';

const turn = createTurns(3, 10_000);

/** Solo vale una llave de Obsidian en `Authorization`. Las cookies y las sesiones no cuentan. */
const needKey: RequestHandler = async (req, res, next) => {
  res.set('Cache-Control', 'private, no-store');
  const token = /^Bearer +(\S+) *$/i.exec(req.headers.authorization ?? '')?.[1];
  try {
    const holder = token && (await holderOf(token, 'obsidian'));
    if (!holder) {
      res.set('WWW-Authenticate', 'Bearer');
      throw keyGone();
    }
    res.locals.readKey = holder;
    next();
  } catch (error) {
    next(error);
  }
};

type Turn = <T>(work: () => Promise<T>) => Promise<T>;

/** `inTurn` deja pasar una petición por cuenta a la vez, para no ahogar a quien usa la web. */
const door =
  (
    work: (holder: KeyHolder, req: Request, res: Response, inTurn: Turn) => Promise<void>
  ): RequestHandler =>
  async (req, res, next) => {
    const holder = res.locals.readKey as KeyHolder;
    const gone = new AbortController();
    res.once('close', () => gone.abort());
    try {
      await work(holder, req, res, inside =>
        turn(
          holder.userId,
          async () => {
            await noteUse(holder.keyId);
            return inside();
          },
          gone.signal
        )
      );
    } catch (error) {
      const image = attachmentFailure(error);
      if (gone.signal.aborted || res.headersSent) {
        res.destroy();
      } else if (error instanceof BusyError || (error as { code?: unknown }).code === '57014') {
        logger.warn('[Obsidian] Sin turno o consulta demasiado larga');
        next(new ServiceUnavailableError('Ahora hay mucho trabajo. Prueba en unos segundos.'));
      } else if (image) {
        next(new AppError(codedError(image.code).error.message, image.status, true, image.code));
      } else {
        next(error);
      }
    }
  };

const answer = (work: (holder: KeyHolder, req: Request, res: Response) => Promise<void>) =>
  door((holder, req, res, inTurn) => inTurn(() => work(holder, req, res)));

const router = Router();
router.use(needKey, obsidianLimiter, express.json({ limit: '512kb' }));

router.get(
  '/notes',
  answer(async (holder, req, res) => {
    const body = JSON.stringify(await listVault(holder));
    const tag = `"${createHash('sha256').update(body).digest('base64url')}"`;
    res.set('ETag', tag);
    // A mano: `fetch` pide sin caché cuando lleva `If-None-Match`, y Express no contestaría 304.
    if (req.headers['if-none-match'] === tag) {
      res.status(304).end();
      return;
    }
    res.type('json').end(body);
  })
);
router.post(
  '/notes/read',
  validate(schema.obsidianReadBody),
  answer(async (holder, req, res) => {
    res.json(await readVaultNotes(holder, req.body.ids));
  })
);
router.put(
  '/notes/:id',
  validateParams(idParams),
  validate(schema.obsidianCreateBody),
  answer(async (holder, req, res) => {
    res.json(await createVaultNote(holder, req.params.id, req.body));
  })
);
router.patch(
  '/notes/:id',
  validateParams(idParams),
  validate(schema.obsidianChangeBody),
  answer(async (holder, req, res) => {
    res.json(await changeVaultNote(holder, req.params.id, req.body));
  })
);
/** El cuerpo es la imagen. Mientras llega no ocupa el turno de la cuenta. */
router.put(
  '/notes/:id/images/:imageId',
  validateParams(vaultImageParams),
  door(async (holder, req, res, inTurn) => {
    const { id, imageId } = req.params;
    let state = await inTurn(() => startVaultImage(holder, id, imageId));
    if (state === 'missing') {
      if (!req.is(['image/jpeg', 'image/png', 'image/webp', 'image/gif'])) {
        throw new AttachmentError('ATTACHMENT_FORMAT');
      }
      await limitsFor(res).decode(holder.userId, async () => {
        const place = await reserveVaultImage(holder, id, imageId);
        await uploadPipeline(attachmentRepository(), getUploadsDir(), place, () =>
          receiveRawImage(req)
        );
      });
      state = 'stored';
    }
    if (state === 'stored') {
      state = await inTurn(() => placeVaultImage(holder, id, imageId));
    }
    res.json({ id: imageId, state });
  })
);
router.post(
  '/notes/:id/trash',
  validateParams(idParams),
  validate(schema.obsidianTrashBody),
  answer(async (holder, req, res) => {
    await trashVaultNote(holder, req.params.id, req.body.rev);
    res.status(204).end();
  })
);
router.post(
  '/folders',
  validate(schema.obsidianFolderBody),
  answer(async (holder, req, res) => {
    res.json(await vaultFolder(holder, req.body.name));
  })
);
router.get(
  '/images/:id',
  validateParams(idParams),
  answer(async (holder, req, res) => {
    const image = await findVaultImage(holder, req.params.id);
    const file =
      image && (await openCanonical(getUploadsDir(), image.object_key).catch(() => null));
    if (!image || !file) {
      throw new NotFoundError('Imagen no encontrada');
    }
    try {
      const bytes = await file.readFile();
      if (bytes.length !== Number(image.bytes)) {
        throw new NotFoundError('Imagen no encontrada');
      }
      res.type(`image/${image.format}`).end(bytes);
    } finally {
      await file.close();
    }
  })
);
router.use((_req, _res, next) => next(new NotFoundError('Aquí no hay nada')));
export default router;
