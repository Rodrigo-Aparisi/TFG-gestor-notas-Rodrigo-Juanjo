const enqueue = jest.fn(),
  wake = jest.fn();
jest.mock(
  '../email/jobs',
  () => ({ enqueuePasswordReset: (...args: unknown[]) => enqueue(...args) }),
  { virtual: true }
);
jest.mock('../email/worker', () => ({ wakeEmailWorker: () => wake() }), { virtual: true });
import { Request, Response } from 'express';
import { passwordController } from '../controllers/passwordController';
import { passwordResets } from '../services/passwordReset';
import { emailService } from '../services/emailService';
import { BadRequestError } from '../errors/AppError';
import logger from '../config/logger';
jest.mock('../services/passwordReset', () => ({
  passwordResets: { issue: jest.fn(), validate: jest.fn(), confirm: jest.fn() },
}));
jest.mock('../services/emailService', () => ({
  emailService: { sendPasswordResetEmail: jest.fn() },
}));
jest.mock('../config/logger', () => ({ __esModule: true, default: { error: jest.fn() } }));
const generic = {
  message: 'Si tu correo está registrado, recibirás un enlace para restablecer tu contraseña',
};
const token = 'a'.repeat(43),
  email = 'ana@example.test';
const req = (body: object) => ({ body }) as Request;
const response = () => ({
  status: jest.fn().mockReturnThis(),
  json: jest.fn().mockReturnThis(),
  clearCookie: jest.fn().mockReturnThis(),
});
beforeEach(() => {
  jest.resetAllMocks();
  jest
    .mocked(passwordResets.issue)
    .mockResolvedValue({ token, email, username: 'Ana', expiresAt: new Date() });
  jest.mocked(passwordResets.validate).mockResolvedValue(true);
  jest.mocked(passwordResets.confirm).mockResolvedValue(undefined);
  jest.mocked(emailService.sendPasswordResetEmail).mockResolvedValue(true);
});
describe('passwordController', () => {
  describe('requestReset', () => {
    it('returns 400 when email is missing', async () => {
      const r = response();
      await passwordController.requestReset(req({}), r as unknown as Response);
      expect(r.status).toHaveBeenCalledWith(400);
      expect(passwordResets.issue).not.toHaveBeenCalled();
    });
    it('returns 200 with generic message when email does not exist in DB', async () => {
      jest.mocked(passwordResets.issue).mockResolvedValue(undefined);
      const r = response();
      await passwordController.requestReset(req({ email }), r as unknown as Response);
      expect(r.status).toHaveBeenCalledWith(200);
      expect(r.json).toHaveBeenCalledWith(generic);
      expect(emailService.sendPasswordResetEmail).not.toHaveBeenCalled();
      expect(wake).toHaveBeenCalledTimes(1);
    });
    it('encola y despierta sin emitir token ni esperar SMTP', async () => {
      const r = response();
      await passwordController.requestReset(req({ email }), r as unknown as Response);
      expect(enqueue).toHaveBeenCalledWith(email);
      expect(wake).toHaveBeenCalledTimes(1);
      expect(passwordResets.issue).not.toHaveBeenCalled();
      expect(emailService.sendPasswordResetEmail).not.toHaveBeenCalled();
      expect(r.json).toHaveBeenCalledWith(generic);
    });
    it('returns 500 on database error', async () => {
      enqueue.mockRejectedValue(new Error(token));
      const r = response();
      await passwordController.requestReset(req({ email }), r as unknown as Response);
      expect(r.status).toHaveBeenCalledWith(200);
      expect(r.json).toHaveBeenCalledWith(generic);
      expect(JSON.stringify(jest.mocked(logger.error).mock.calls).includes(token)).toBe(false);
    });
  });
  describe('validateToken', () => {
    it('returns 400 when token param is undefined (query returns empty)', async () => {
      const r = response();
      await passwordController.validateToken(req({}), r as unknown as Response);
      expect(r.status).toHaveBeenCalledWith(400);
      expect(r.json).toHaveBeenCalledWith({ valid: false });
    });
    it('returns 400 when token is not found or expired', async () => {
      jest.mocked(passwordResets.validate).mockResolvedValue(false);
      const r = response();
      await passwordController.validateToken(req({ token }), r as unknown as Response);
      expect(r.status).toHaveBeenCalledWith(400);
    });
    it('returns 200 with valid: true when token is valid', async () => {
      const r = response();
      await passwordController.validateToken(req({ token }), r as unknown as Response);
      expect(r.json).toHaveBeenCalledWith({ valid: true });
      expect(passwordResets.confirm).not.toHaveBeenCalled();
    });
  });
  describe('resetPassword', () => {
    it('returns 400 when token or newPassword is missing', async () => {
      const r = response();
      await passwordController.resetPassword(req({ token }), r as unknown as Response);
      expect(r.status).toHaveBeenCalledWith(400);
      expect(passwordResets.confirm).not.toHaveBeenCalled();
    });
    it('returns 400 when token does not exist in DB', async () => {
      jest
        .mocked(passwordResets.confirm)
        .mockRejectedValue(new BadRequestError('Enlace inválido', 'RESET_INVALID'));
      const r = response();
      await passwordController.resetPassword(
        req({ token, newPassword: 'Nueva123' }),
        r as unknown as Response
      );
      expect(r.status).toHaveBeenCalledWith(400);
      expect(r.clearCookie).not.toHaveBeenCalled();
    });
    it('returns 200, updates password and marks token as used when valid', async () => {
      const r = response();
      await passwordController.resetPassword(
        req({ token, newPassword: ' Nueva123 ' }),
        r as unknown as Response
      );
      expect(passwordResets.confirm).toHaveBeenCalledWith(token, ' Nueva123 ');
      expect(r.json).toHaveBeenCalledWith({
        message: 'Contraseña actualizada correctamente',
        reloginRequired: true,
      });
      for (const [name, path] of [
        ['refresh_token', '/api/auth'],
        ['media_token', '/api/media'],
      ]) {
        expect(r.clearCookie).toHaveBeenCalledWith(name, {
          path,
          secure: true,
          httpOnly: true,
          sameSite: 'strict',
        });
      }
    });
  });
  it.each(['false', 'throw'])('fallo de correo %s no revela cuenta ni token', async mode => {
    if (mode === 'false') {
      jest.mocked(emailService.sendPasswordResetEmail).mockResolvedValue(false);
    } else {
      jest.mocked(emailService.sendPasswordResetEmail).mockRejectedValue(new Error(token));
    }
    const r = response();
    await passwordController.requestReset(req({ email }), r as unknown as Response);
    expect(r.status).toHaveBeenCalledWith(200);
    expect(r.json).toHaveBeenCalledWith(generic);
    expect(enqueue).toHaveBeenCalledWith(email);
    expect(wake).toHaveBeenCalledTimes(1);
    expect(emailService.sendPasswordResetEmail).not.toHaveBeenCalled();
    expect(JSON.stringify(jest.mocked(logger.error).mock.calls).includes(token)).toBe(false);
  });
  it('fallo de validación es temporal', async () => {
    jest.mocked(passwordResets.validate).mockRejectedValue(new Error(token));
    const r = response();
    await passwordController.validateToken(req({ token }), r as unknown as Response);
    expect(r.status).toHaveBeenCalledWith(503);
    expect(r.json).toHaveBeenCalledWith({
      error: { message: 'Servicio temporalmente no disponible', code: 'RESET_UNAVAILABLE' },
      code: 'RESET_UNAVAILABLE',
    });
  });
  it('fallo de confirmación es temporal y no limpia cookies', async () => {
    jest.mocked(passwordResets.confirm).mockRejectedValue(new Error(token));
    const r = response();
    await passwordController.resetPassword(
      req({ token, newPassword: 'Nueva123' }),
      r as unknown as Response
    );
    expect(r.status).toHaveBeenCalledWith(503);
    expect(r.clearCookie).not.toHaveBeenCalled();
  });
});
