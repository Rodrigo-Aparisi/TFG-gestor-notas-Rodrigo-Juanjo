import { Request, Router } from 'express';
import { asyncHandler } from '../middleware/errorHandler';
import { strictApiLimiter } from '../middleware/rateLimiter';
import { validate, validateParams } from '../middleware/validate';
import { idParams } from '../validation/schemas/operations.schema';
import { keyAutonomyBody, readKeyBody } from '../validation/schemas/readKey.schema';
import {
  createReadKey,
  deleteReadKey,
  KeyRequester,
  listReadKeys,
  setKeyAutonomy,
} from './service';

const requester = (req: Request): KeyRequester => {
  const { id, sessionId, authVersion } = req.user!;
  return { id, sessionId: sessionId!, authVersion: authVersion! };
};

/** Va dentro de las rutas de la cuenta, que ya exigen una sesión abierta. */
const router = Router();
router.use((_req, res, next) => {
  res.set('Cache-Control', 'private, no-store');
  next();
});
router.get(
  '/',
  asyncHandler(async (req, res) => {
    res.json({ keys: await listReadKeys(req.user!.id) });
  })
);
router.post(
  '/',
  strictApiLimiter,
  validate(readKeyBody),
  asyncHandler(async (req, res) => {
    res.status(201).json(await createReadKey(requester(req), req.body));
  })
);
router.patch(
  '/:id',
  strictApiLimiter,
  validateParams(idParams),
  validate(keyAutonomyBody),
  asyncHandler(async (req, res) => {
    res.json({ key: await setKeyAutonomy(requester(req), req.params.id, req.body) });
  })
);
router.delete(
  '/:id',
  validateParams(idParams),
  asyncHandler(async (req, res) => {
    await deleteReadKey(req.user!.id, req.params.id);
    res.status(204).end();
  })
);
export default router;
