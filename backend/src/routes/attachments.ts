import { codedError } from '../middleware/errorHandler';
import { limitsFor } from '../middleware/rateLimiter';
import { Router, Request, Response } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { authenticateToken } from '../middleware/auth';
import { getUploadsDir } from '../config/uploads';
import { attachmentRepository } from '../attachments/runtime';
import { AttachmentError, Target } from '../attachments/repository';
import { attachmentFailure } from '../attachments/failures';
import { MAX_IMAGE_BYTES, receiveImage } from '../attachments/receive';
import { uploadPipeline } from '../attachments/pipeline';
import { descriptor, visibleAttachments, MediaKind } from '../media/registry';
const router = Router(),
  id = z.string().uuid();
const body = z.object({ attachmentId: id }).strict();
const parser = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_IMAGE_BYTES, files: 1, fields: 0, parts: 1 },
}).single('image');
const target = (req: Request): Target =>
  req.path.startsWith('/user-groups/')
    ? {
        kind: 'group',
        groupId: id.parse(req.params.groupId),
        id: req.params.noteId ? id.parse(req.params.noteId) : undefined,
      }
    : req.path.startsWith('/account/')
      ? { kind: 'profile' }
      : { kind: 'personal', id: req.params.noteId ? id.parse(req.params.noteId) : undefined };
const wrap =
  (work: (req: Request, res: Response) => Promise<void>) => (req: Request, res: Response) => {
    void work(req, res).catch(e => {
      if (res.headersSent) {
        res.destroy();
        return;
      }
      const failure = attachmentFailure(e) ?? { status: 503, code: 'ATTACHMENT_TEMPORARY' };
      if (failure.status === 429) {
        res.set('Retry-After', '1');
      }
      res.status(failure.status).json(codedError(failure.code));
    });
  };
const urls = [
  '/notes/upload-image',
  '/account/upload-profile-image',
  '/user-groups/:groupId/notes/upload-image',
];
router.post(
  urls,
  authenticateToken,
  wrap(async (req, res) => {
    const user = req.user;
    if (!user) {
      throw new AttachmentError('ATTACHMENT_INVALID');
    }
    await limitsFor(res).decode(user.id, async () => {
      const query = z.object({ noteId: id.optional() }).strict().parse(req.query);
      const t = target(req);
      if (query.noteId) {
        if (t.kind === 'profile') {
          throw new AttachmentError('ATTACHMENT_INVALID');
        }
        t.id = query.noteId;
      }
      const repo = attachmentRepository(),
        a = await repo.reserve(user.id, t);
      const row = await uploadPipeline(repo, getUploadsDir(), a, () =>
        receiveImage(req, done => parser(req, res, error => done(error, req.file?.buffer)))
      );
      res.status(201).json({ attachment: descriptor('pending', row.id, row) });
    });
  })
);
for (const url of [
  '/notes/:noteId/attachments',
  '/user-groups/:groupId/notes/:noteId/attachments',
  '/account/attachments',
]) {
  router.post(
    url,
    authenticateToken,
    wrap(async (req, res) => {
      const t = target(req),
        repo = attachmentRepository();
      await repo.add(req.user!.id, t, body.parse(req.body).attachmentId);
      const kind: MediaKind =
        t.kind === 'personal' ? 'notes' : t.kind === 'group' ? 'group-notes' : 'profiles';
      const context = t.kind === 'profile' ? req.user!.id : t.id!;
      const rows = await visibleAttachments(repo.db, req.user!.id, kind, context, repo.now());
      res.json({ items: rows.map(a => descriptor(kind, context, a)) });
    })
  );
  router.delete(
    url + '/:attachmentId',
    authenticateToken,
    wrap(async (req, res) => {
      z.object({})
        .strict()
        .parse(req.body || {});
      await attachmentRepository().remove(
        req.user!.id,
        target(req),
        id.parse(req.params.attachmentId)
      );
      res.status(204).end();
    })
  );
}
router.delete(
  '/attachments/pending/:attachmentId',
  authenticateToken,
  wrap(async (req, res) => {
    z.object({})
      .strict()
      .parse(req.body || {});
    await attachmentRepository().discard(req.user!.id, id.parse(req.params.attachmentId));
    res.status(204).end();
  })
);
export default router;
