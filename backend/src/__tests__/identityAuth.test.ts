import { Request, Response } from 'express';
import bcrypt from 'bcrypt';
import { pool } from '../database';
import { register, login } from '../controllers/auth.controller';
import { accountController } from '../controllers/accountController';
import { passwordController } from '../controllers/passwordController';
import { emailService } from '../services/emailService';
import {
  registerSchema,
  loginSchema,
  updateUserSchema,
  requestResetSchema,
} from '../validation/schemas/user.schema';
jest.mock('../database', () => ({ pool: { query: jest.fn() } }));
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
  ({ body, user: { id: '550e8400-e29b-41d4-a716-446655440000' } }) as Request;
beforeEach(() => {
  q.mockReset();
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
  q.mockResolvedValueOnce({
    rows: [{ username: 'Ana', email: 'a@example.test', password: 'hash' }],
  }).mockRejectedValueOnce(Object.assign(new Error('SEÑUELO'), { code: '23505' }));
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
  q.mockResolvedValueOnce({
    rows: [{ id: 'u', username: 'Ana', email: 'ana@example.test', password: 'hash' }],
  })
    .mockResolvedValueOnce({ rows: [] })
    .mockResolvedValueOnce({ rows: [] });
  await login(req({ email: ' ANA@example.test ', password: ' vieja ' }), res(), jest.fn());
  expect(q).toHaveBeenCalledWith(expect.stringContaining('email_key = lower(btrim($1))'), [
    ' ANA@example.test ',
  ]);
  expect(bcrypt.compare).toHaveBeenCalledWith(' vieja ', 'hash');
});
it('reset usa la clave y el destino almacenado', async () => {
  q.mockResolvedValueOnce({
    rows: [{ id: 'u', username: 'Ana', email: 'ana@example.test' }],
  }).mockResolvedValueOnce({ rows: [] });
  await passwordController.requestReset(req({ email: ' ANA@example.test ' }), res());
  expect(q.mock.calls[0]).toEqual([
    expect.stringContaining('email_key = lower(btrim($1))'),
    [' ANA@example.test '],
  ]);
  expect(emailService.sendPasswordResetEmail).toHaveBeenCalledWith(
    'ana@example.test',
    expect.any(String),
    'Ana'
  );
});
it('edición parcial conserva identidad y compara contraseña literal', async () => {
  q.mockResolvedValueOnce({
    rows: [{ username: 'Ana', email: 'a@example.test', password: 'hash' }],
  }).mockResolvedValueOnce({
    rows: [{ id: 'u', username: 'Ana', email: 'a@example.test', profile_image: null }],
  });
  await accountController.updateUser(
    req({ currentPassword: ' vieja ', newPassword: ' Nueva123 ' }),
    res(),
    jest.fn()
  );
  expect(bcrypt.compare).toHaveBeenCalledWith(' vieja ', 'hash');
  expect(bcrypt.hash).toHaveBeenCalledWith(' Nueva123 ', 10);
  expect(q.mock.calls[1][1].slice(0, 2)).toEqual(['Ana', 'a@example.test']);
});
