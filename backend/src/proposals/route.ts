import { RequestHandler, Router } from 'express';
import { authenticateToken } from '../middleware/auth';
import { asyncHandler } from '../middleware/errorHandler';
import { validate, validateParams } from '../middleware/validate';
import { noteConflict } from '../services/noteHistory';
import { emptyBody, idParams } from '../validation/schemas/operations.schema';
import { acceptProposalBody } from '../validation/schemas/proposal.schema';
import { acceptProposal, NoteChangedError, rejectProposal, undoProposal } from './decide';
import { listProposals, readProposal } from './list';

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

const deciding = (
  decide: (userId: string, id: string, body: never) => Promise<void>
): RequestHandler =>
  asyncHandler(async (req, res) => {
    const userId = req.user!.id;
    try {
      await decide(userId, req.params.id as string, req.body as never);
    } catch (error) {
      if (error instanceof NoteChangedError) {
        res.status(409).json(noteConflict(error.note));
        return;
      }
      throw error;
    }
    res.json({ proposal: await readProposal(userId, req.params.id as string) });
  });

router.post(
  '/:id/accept',
  validateParams(idParams),
  validate(acceptProposalBody),
  deciding(acceptProposal)
);
router.post('/:id/reject', validateParams(idParams), validate(emptyBody), deciding(rejectProposal));
router.post('/:id/undo', validateParams(idParams), validate(emptyBody), deciding(undoProposal));

export default router;
