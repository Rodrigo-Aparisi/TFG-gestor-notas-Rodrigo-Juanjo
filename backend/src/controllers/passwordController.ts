import { Response } from 'express';
import { BodyRequest } from '../middleware/validate';
import * as schemas from '../validation/schemas/user.schema';
import { passwordResets } from '../services/passwordReset';
import { enqueuePasswordReset } from '../email/jobs';
import { wakeEmailWorker } from '../email/worker';
import { clearSessionCookies } from '../services/sessionCredentials';
import { AppError } from '../errors/AppError';
import logger from '../config/logger';
const generic = {
  message: 'Si tu correo está registrado, recibirás un enlace para restablecer tu contraseña',
};
const unavailable = {
  error: { message: 'Servicio temporalmente no disponible', code: 'RESET_UNAVAILABLE' },
  code: 'RESET_UNAVAILABLE',
};
export const passwordController = {
  async requestReset(req: BodyRequest<typeof schemas.requestResetSchema>, res: Response) {
    if (!req.body.email) {
      return res.status(400).json({
        error: { message: 'El correo electrónico es requerido', code: 'VALIDATION_ERROR' },
      });
    }
    try {
      await enqueuePasswordReset(req.body.email);
    } catch {
      logger.error('reset_emision_no_disponible');
    } finally {
      wakeEmailWorker();
    }
    return res.status(200).json(generic);
  },
  async validateToken(req: BodyRequest<typeof schemas.validateResetTokenSchema>, res: Response) {
    try {
      const valid = Boolean(req.body.token) && (await passwordResets.validate(req.body.token));
      return res.status(valid ? 200 : 400).json({ valid });
    } catch {
      logger.error('reset_validacion_no_disponible');
      return res.status(503).json(unavailable);
    }
  },
  async resetPassword(req: BodyRequest<typeof schemas.resetPasswordSchema>, res: Response) {
    const { token, newPassword } = req.body;
    if (!token || !newPassword) {
      return res.status(400).json({
        error: { message: 'Token y nueva contraseña son requeridos', code: 'VALIDATION_ERROR' },
      });
    }
    try {
      await passwordResets.confirm(token, newPassword);
      clearSessionCookies(res);
      return res
        .status(200)
        .json({ message: 'Contraseña actualizada correctamente', reloginRequired: true });
    } catch (error) {
      if (error instanceof AppError && error.code === 'RESET_INVALID') {
        return res.status(400).json({
          error: { message: 'Enlace inválido o expirado', code: 'RESET_INVALID' },
          code: 'RESET_INVALID',
        });
      }
      if (error instanceof AppError && error.code === 'PASSWORD_UNCHANGED') {
        return res.status(400).json({ error: { message: error.message, code: error.code } });
      }
      logger.error('reset_confirmacion_no_disponible');
      return res.status(503).json(unavailable);
    }
  },
};
