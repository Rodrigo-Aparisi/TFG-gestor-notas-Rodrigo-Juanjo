import type { AuthenticationResponseJSON, RegistrationResponseJSON } from '@simplewebauthn/server';
import { Request, RequestHandler, Router } from 'express';
import { sendSession } from '../controllers/auth.controller';
import { wakeEmailWorker } from '../email/worker';
import { SessionOwner } from '../services/sessions';
import { asyncHandler } from '../middleware/errorHandler';
import { passkeyLimiter, strictApiLimiter } from '../middleware/rateLimiter';
import { validate, validateParams } from '../middleware/validate';
import { idParams } from '../validation/schemas/operations.schema';
import {
  passkeyAddBody,
  passkeyEnterBody,
  passkeyNameBody,
  passkeyOptionsBody,
  passkeyPasswordBody,
} from '../validation/schemas/passkey.schema';
import { passkeyDomain, passkeys } from './service';

/** Sin dominio de passkeys, estas rutas no existen. */
const onlyWithDomain: RequestHandler = (_req, res, next) => {
  if (!passkeyDomain()) {
    next('router');
    return;
  }
  res.set('Cache-Control', 'private, no-store');
  next();
};
const owner = (req: Request): SessionOwner => {
  const { id, sessionId, authVersion } = req.user!;
  return { id, sessionId: sessionId!, authVersion: authVersion! };
};

/** La entrada, sin sesión: `/auth/passkey`. */
export const passkeyEntry = Router();
passkeyEntry.use(onlyWithDomain);
// Así sabe la web si hay que enseñar el botón.
passkeyEntry.get('/', (_req, res) => {
  res.status(204).end();
});
passkeyEntry.post(
  '/options',
  passkeyLimiter,
  asyncHandler(async (_req, res) => {
    res.json(await passkeys.enterOptions());
  })
);
passkeyEntry.post(
  '/',
  passkeyLimiter,
  validate(passkeyEnterBody),
  asyncHandler(async (req, res) => {
    sendSession(res, await passkeys.enter(req.body as AuthenticationResponseJSON));
  })
);

/** Las de la cuenta: va dentro de sus rutas, que ya exigen una sesión abierta. */
export const accountPasskeys = Router();
accountPasskeys.use(onlyWithDomain);
accountPasskeys.get(
  '/',
  asyncHandler(async (req, res) => {
    res.json({ passkeys: await passkeys.list(req.user!.id) });
  })
);
accountPasskeys.post(
  '/options',
  strictApiLimiter,
  validate(passkeyOptionsBody),
  asyncHandler(async (req, res) => {
    res.json(await passkeys.addOptions(owner(req), req.body.password, req.body.code));
  })
);
accountPasskeys.post(
  '/',
  validate(passkeyAddBody),
  asyncHandler(async (req, res) => {
    const { name, response } = req.body as { name: string; response: RegistrationResponseJSON };
    const added = await passkeys.add(owner(req), { name, response });
    wakeEmailWorker();
    res.status(201).json(added);
  })
);
accountPasskeys.patch(
  '/:id',
  validateParams(idParams),
  validate(passkeyNameBody),
  asyncHandler(async (req, res) => {
    res.json(await passkeys.rename(req.user!.id, req.params.id, req.body.name));
  })
);
accountPasskeys.post(
  '/:id/remove',
  strictApiLimiter,
  validateParams(idParams),
  validate(passkeyPasswordBody),
  asyncHandler(async (req, res) => {
    await passkeys.remove(owner(req), req.params.id, req.body.password);
    res.status(204).end();
  })
);
