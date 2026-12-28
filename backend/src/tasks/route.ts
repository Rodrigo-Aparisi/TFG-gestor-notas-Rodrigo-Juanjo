import { Router } from 'express';
import { authenticateToken } from '../middleware/auth';
import { asyncHandler } from '../middleware/errorHandler';
import { validate } from '../middleware/validate';
import { checkTaskBody } from '../validation/schemas/task.schema';
import { checkTask, listTasks } from './list';

/** Lo que otras personas de sus grupos le han pedido a quien pregunta. */
const router = Router();
router.use(authenticateToken);
router.use((_req, res, next) => {
  res.set('Cache-Control', 'private, no-store');
  next();
});
router.get(
  '/',
  asyncHandler(async (req, res) => {
    res.json({ tasks: await listTasks(req.user!.id) });
  })
);
router.post(
  '/check',
  validate(checkTaskBody),
  asyncHandler(async (req, res) => {
    res.json(await checkTask(req.user!.id, req.body));
  })
);

export default router;
