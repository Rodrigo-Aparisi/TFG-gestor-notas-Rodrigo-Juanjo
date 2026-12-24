import { Request, Response } from 'express';
import { UnauthorizedError } from '../errors/AppError';
import { BodyRequest } from '../middleware/validate';
import { pushDevices } from '../push/devices';
import { reminderService } from '../reminders/service';
import { digest } from '../services/sessionCredentials';
import * as schema from '../validation/schemas/push.schema';

function userId(req: { user?: Request['user'] }): string {
  if (!req.user?.id) {
    throw new UnauthorizedError('Usuario no autenticado');
  }
  return req.user.id;
}
const state = (req: { user?: Request['user'] }) =>
  pushDevices.state(userId(req), req.user?.sessionId);

export const pushController = {
  async getState(req: Request, res: Response) {
    res.json(await state(req));
  },

  async register(req: BodyRequest<typeof schema.pushDeviceSchema>, res: Response) {
    const deviceId = await pushDevices.register(userId(req), req.user?.sessionId, req.body);
    res.json({ deviceId, ...(await state(req)) });
  },

  async remove(req: Request, res: Response) {
    await pushDevices.remove(userId(req), req.params.id);
    res.json(await state(req));
  },

  async configure(req: BodyRequest<typeof schema.pushSettingsSchema>, res: Response) {
    await pushDevices.configure(userId(req), req.body);
    res.json(await state(req));
  },

  async test(req: BodyRequest<typeof schema.pushTestSchema>, res: Response) {
    await pushDevices.test(userId(req), req.body.deviceId);
    res.json({ success: true });
  },

  /** Un botón del propio aviso. No hay sesión: la llave que viajó dentro del aviso es el permiso. */
  async act(req: BodyRequest<typeof schema.pushActSchema>, res: Response) {
    const { body } = req;
    res.json(
      await reminderService.actOnDelivery(
        digest(body.token),
        body.action === 'snooze' ? { until: new Date(body.until) } : {}
      )
    );
  },
};
