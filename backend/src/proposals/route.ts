import { Request, RequestHandler, Response, Router } from 'express';
import { authenticateToken } from '../middleware/auth';
import { asyncHandler } from '../middleware/errorHandler';
import { validate, validateParams } from '../middleware/validate';
import { noteConflict } from '../services/noteHistory';
import { emptyBody, idParams } from '../validation/schemas/operations.schema';
import {
  acceptProposalBody,
  personProposalBody,
  sharedProposalParams,
} from '../validation/schemas/proposal.schema';
import { acceptProposal, NoteChangedError, rejectProposal, undoProposal } from './decide';
import { listProposals, readProposal } from './list';
import { listMine, sendGroupProposal, sendProposal, withdrawProposal } from './people';

/** Decide siempre la sesión de la persona: una llave no entra por aquí. */
const router = Router();
router.use(authenticateToken);
router.use((_req, res, next) => {
  res.set('Cache-Control', 'private, no-store');
  next();
});
router.get(
  '/',
  asyncHandler(async (req, res) => {
    res.json(await listProposals(req.user!.id));
  })
);

/** Si la nota ha cambiado, la respuesta lleva la de ahora. */
const orConflict = (handler: (req: Request, res: Response) => Promise<void>): RequestHandler =>
  asyncHandler(async (req, res) => {
    try {
      await handler(req, res);
    } catch (error) {
      if (!(error instanceof NoteChangedError)) {
        throw error;
      }
      res.status(409).json(noteConflict(error.note));
    }
  });

const deciding = (decide: (userId: string, id: string, body: never) => Promise<void>) =>
  orConflict(async (req, res) => {
    const [userId, id] = [req.user!.id, req.params.id as string];
    await decide(userId, id, req.body as never);
    res.json({ proposal: await readProposal(userId, id) });
  });

// Las de personas: proponer en una nota que solo se puede leer, ver las propias y retirarlas.
router.post(
  '/shared/:noteId',
  validateParams(sharedProposalParams),
  validate(personProposalBody),
  orConflict(async (req, res) => {
    const userId = req.user!.id;
    const id = await sendProposal(userId, req.params.noteId as string, req.body);
    res.status(201).json({ proposal: (await listMine(userId, id))[0] });
  })
);
router.post(
  '/group/:noteId',
  validateParams(sharedProposalParams),
  validate(personProposalBody),
  orConflict(async (req, res) => {
    const userId = req.user!.id;
    const id = await sendGroupProposal(userId, req.params.noteId as string, req.body);
    res.status(201).json({ proposal: (await listMine(userId, id))[0] });
  })
);
router.get(
  '/mine',
  asyncHandler(async (req, res) => {
    res.json({ proposals: await listMine(req.user!.id) });
  })
);
router.delete(
  '/mine/:id',
  validateParams(idParams),
  asyncHandler(async (req, res) => {
    await withdrawProposal(req.user!.id, req.params.id as string);
    res.status(204).end();
  })
);

router.post(
  '/:id/accept',
  validateParams(idParams),
  validate(acceptProposalBody),
  deciding(acceptProposal)
);
router.post('/:id/reject', validateParams(idParams), validate(emptyBody), deciding(rejectProposal));
router.post('/:id/undo', validateParams(idParams), validate(emptyBody), deciding(undoProposal));

export default router;
