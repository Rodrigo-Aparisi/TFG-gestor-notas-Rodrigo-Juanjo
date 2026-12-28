import { Request, Router } from 'express';
import { sendSession } from '../controllers/auth.controller';
import { wakeEmailWorker } from '../email/worker';
import { asyncHandler } from '../middleware/errorHandler';
import { secondStepLimiter, strictApiLimiter } from '../middleware/rateLimiter';
import { validate } from '../middleware/validate';
import { SessionOwner, sessions } from '../services/sessions';
import {
  secondStepConfirmBody,
  secondStepEnterBody,
  secondStepGuardedBody,
  secondStepStartBody,
} from '../validation/schemas/secondStep.schema';
import { secondSteps } from './service';

const owner = (req: Request): SessionOwner => {
  const { id, sessionId, authVersion } = req.user!;
  return { id, sessionId: sessionId!, authVersion: authVersion! };
};

/** `/auth/second-step`. Existe aunque falte la clave: quien lo tiene encendido entra con rescate. */
export const secondStepEntry = Router();
secondStepEntry.post(
  '/',
  secondStepLimiter,
  validate(secondStepEnterBody),
  asyncHandler(async (req, res) => {
    sendSession(res, await sessions.finishLogin(req.body.ticket, req.body.code));
  })
);

/** Va dentro de las rutas de la cuenta, que ya exigen una sesión abierta. */
export const accountSecondStep = Router();
accountSecondStep.use((_req, res, next) => {
  res.set('Cache-Control', 'private, no-store');
  next();
});
accountSecondStep.get(
  '/',
  asyncHandler(async (req, res) => {
    res.json(await secondSteps.status(req.user!.id));
  })
);
accountSecondStep.post(
  '/start',
  strictApiLimiter,
  validate(secondStepStartBody),
  asyncHandler(async (req, res) => {
    res.json(await secondSteps.start(owner(req), req.body.password));
  })
);
accountSecondStep.post(
  '/confirm',
  strictApiLimiter,
  validate(secondStepConfirmBody),
  asyncHandler(async (req, res) => {
    await secondSteps.confirm(owner(req), req.body.code, req.body.rescueCode);
    wakeEmailWorker();
    res.status(204).end();
  })
);
accountSecondStep.post(
  '/disable',
  strictApiLimiter,
  validate(secondStepGuardedBody),
  asyncHandler(async (req, res) => {
    await secondSteps.disable(owner(req), req.body.password, req.body.code);
    wakeEmailWorker();
    res.status(204).end();
  })
);
accountSecondStep.post(
  '/rescue',
  strictApiLimiter,
  validate(secondStepGuardedBody),
  asyncHandler(async (req, res) => {
    const { password, code } = req.body;
    res.json({ rescueCodes: await secondSteps.newRescue(owner(req), password, code) });
  })
);
