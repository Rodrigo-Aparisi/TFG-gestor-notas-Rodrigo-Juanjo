import { createSessionService } from '../services/sessions';
import { AccessClaims } from '../services/sessionCredentials';
import { Request, Response } from 'express';
import bcrypt from 'bcrypt';
import { pool } from '../database';
import { register } from '../controllers/auth.controller';
import { accountController } from '../controllers/accountController';
import { passwordController } from '../controllers/passwordController';
import { passwordResets } from '../services/passwordReset';
import { runEmailJob } from '../email/worker';
import { emailJobs } from '../email/jobs';
import { emailService } from '../services/emailService';
import {
  registerSchema,
  loginSchema,
  updateUserSchema,
  requestResetSchema,
} from '../validation/schemas/user.schema';
jest.mock('../database', () => ({ pool: { query: jest.fn(), connect: jest.fn() } }));
jest.mock('bcrypt', () => ({
  hash: jest.fn(async () => 'hash_sintetico'),
  compare: jest.fn(async () => true),
}));
jest.mock('../services/emailService', () => ({
  emailService: { sendPasswordResetEmail: jest.fn(async () => true) },
}));
const q = pool.query as jest.Mock;
const res = () =>
  ({
    status: jest.fn().mockReturnThis(),
    json: jest.fn(),
    cookie: jest.fn(),
  }) as unknown as Response;
const req = (body: object) =>
  ({
    body,
    user: { id: principal.id, email: 'a@example.test', sessionId: principal.sid, authVersion: 1 },
  }) as unknown as Request;
beforeEach(() => {
  q.mockReset();
});
const principal: AccessClaims = {
  id: '550e8400-e29b-41d4-a716-446655440000',
  sid: '550e8400-e29b-41d4-a716-446655440001',
  ver: 1,
  purpose: 'access',
};
const oldUser = {
  id: principal.id,
  username: 'Ana',
  email: 'a@example.test',
  password: 'hash',
  auth_version: 1,
  profile_image: null,
  created_at: new Date(),
};
const live = {
  id: principal.sid,
  user_id: principal.id,
  auth_version: 1,
  expires_at: new Date(Date.now() + 604800000),
  revoked_at: null,
};
const identityService = createSessionService(pool);
beforeEach(() => {
  jest.mocked(pool.connect).mockImplementation((async () => ({
    query: async (sql: string, params?: unknown[]) =>
      /^(BEGIN|COMMIT|ROLLBACK)$/.test(sql) ? { rows: [] } : q(sql, params),
    release: jest.fn(),
  })) as unknown as typeof pool.connect);
  jest.mocked(bcrypt.compare).mockImplementation(async () => true);
  jest.mocked(bcrypt.hash).mockImplementation(async () => 'hash_sintetico');
});
it('recorta identidad ASCII y conserva visibles y contraseña literal', () => {
  expect(
    registerSchema.parse({ username: ' Ana ', email: ' ANA@example.test ', password: ' Clave123 ' })
  ).toEqual({ username: 'Ana', email: 'ANA@example.test', password: ' Clave123 ' });
  expect(loginSchema.parse({ email: ' ANA@example.test ', password: ' vieja ' })).toEqual({
    email: 'ANA@example.test',
    password: ' vieja ',
  });
  expect(
    updateUserSchema.parse({ email: ' ANA@example.test ', currentPassword: ' vieja ' })
  ).toEqual({ email: 'ANA@example.test', currentPassword: ' vieja ' });
});
it('rechaza correo inválido sin aplicar reglas de proveedor', () => {
  expect(requestResetSchema.safeParse({ email: 'a..b@example.test' }).success).toBe(false);
  expect(requestResetSchema.parse({ email: ' A+B@example.test ' })).toEqual({
    email: 'A+B@example.test',
  });
});
it('registro 23505 produce 409 sin detalle de otra cuenta', async () => {
  q.mockRejectedValueOnce(
    Object.assign(new Error('SEÑUELO_otro_email'), { code: '23505', detail: 'SEÑUELO' })
  );
  const next = jest.fn();
  await register(
    req({ username: 'Ana', email: 'a@example.test', password: 'Clave123' }),
    res(),
    next
  );
  expect(next).toHaveBeenCalledWith(
    expect.objectContaining({
      statusCode: 409,
      message: 'El usuario o correo ya existe',
      code: 'USER_EXISTS',
    })
  );
  expect(next.mock.calls[0][0].message).not.toContain('SEÑUELO');
});
it('edición 23505 produce el mismo conflicto cerrado', async () => {
  q.mockResolvedValueOnce({ rows: [oldUser] })
    .mockResolvedValueOnce({ rows: [live] })
    .mockRejectedValueOnce(Object.assign(new Error('SEÑUELO'), { code: '23505' }));
  const next = jest.fn();
  await accountController.updateUser(
    req({ username: 'Bea', currentPassword: ' vieja ' }),
    res(),
    next
  );
  expect(next).toHaveBeenCalledWith(
    expect.objectContaining({ statusCode: 409, message: 'El usuario o correo ya existe' })
  );
});
it('login consulta la clave SQL y no transforma la contraseña', async () => {
  q.mockResolvedValueOnce({ rows: [oldUser] })
    // Sin segundo paso
    .mockResolvedValueOnce({ rows: [] })
    .mockResolvedValueOnce({ rows: [live] })
    .mockResolvedValueOnce({ rows: [] })
    .mockResolvedValueOnce({ rows: [] });
  await identityService.login(' ANA@example.test ', ' vieja ');
  expect(q).toHaveBeenCalledWith(expect.stringContaining('email_key = lower(btrim($1))'), [
    ' ANA@example.test ',
  ]);
  expect(bcrypt.compare).toHaveBeenCalledWith(' vieja ', 'hash');
});
it('reset usa la clave y el destino almacenado', async () => {
  q.mockResolvedValueOnce({ rows: [] });
  await passwordController.requestReset(req({ email: ' ANA@example.test ' }), res());
  expect(q.mock.calls[0]).toEqual([
    expect.stringContaining('email_key=lower(btrim($1))'),
    [' ANA@example.test ', expect.any(Date)],
  ]);
  expect(q).toHaveBeenCalledTimes(1);
  expect(emailService.sendPasswordResetEmail).not.toHaveBeenCalled();
  q.mockResolvedValueOnce({
    rows: [{ id: 'u', username: 'Ana', email: 'ana@example.test' }],
  }).mockResolvedValue({ rows: [] });
  const job = { kind: 'password_reset' as const, id: 'j', user_id: 'u' };
  const claim = jest.spyOn(emailJobs, 'claimEmailJob').mockResolvedValueOnce(job as never);
  const current = jest.spyOn(emailJobs, 'isCurrent').mockResolvedValue(true);
  const finish = jest.spyOn(emailJobs, 'finishEmailJob').mockResolvedValue(undefined);
  try {
    await runEmailJob(emailJobs, emailService, passwordResets);
    expect(q).toHaveBeenCalledWith(expect.stringContaining('WHERE id = $1 FOR UPDATE'), ['u']);
    expect(emailService.sendPasswordResetEmail).toHaveBeenCalledWith(
      'ana@example.test',
      expect.any(String),
      'Ana'
    );
  } finally {
    claim.mockRestore();
    current.mockRestore();
    finish.mockRestore();
  }
});
it('edición parcial conserva identidad y compara contraseña literal', async () => {
  (bcrypt.compare as jest.Mock).mockImplementation(async (plain: string) => plain === ' vieja ');
  q.mockResolvedValueOnce({ rows: [oldUser] })
    .mockResolvedValueOnce({ rows: [live] })
    .mockResolvedValueOnce({ rows: [oldUser] })
    .mockResolvedValue({ rows: [] });
  await identityService.updateAccount(principal, {
    currentPassword: ' vieja ',
    newPassword: ' Nueva123 ',
  });
  expect(bcrypt.compare).toHaveBeenCalledWith(' vieja ', 'hash');
  expect(bcrypt.hash).toHaveBeenCalledWith(' Nueva123 ', 10);
  expect(q.mock.calls.find(([sql]) => sql.startsWith('UPDATE users'))![1].slice(0, 2)).toEqual([
    'Ana',
    'a@example.test',
  ]);
});
