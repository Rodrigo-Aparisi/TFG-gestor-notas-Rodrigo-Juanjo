import { Router } from 'express';
import { checkMediaSession } from '../media/session';
const router = Router();
router.use(checkMediaSession());
router.get('/session', (_req, res) => {
  res.status(204).end();
});
export default router;
