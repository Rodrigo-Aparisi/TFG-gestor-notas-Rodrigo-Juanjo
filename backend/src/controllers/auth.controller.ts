import { SecondStepRequiredError } from '../secondStep/check';
import { OpenedSession, sessions } from '../services/sessions';
import { setSessionCookies, clearSessionCookies } from '../services/sessionCredentials';
import { BodyRequest } from '../middleware/validate';
import * as schema_user from '../validation/schemas/user.schema';
import { Request, Response, NextFunction } from 'express';
import bcrypt from 'bcrypt';
import { pool } from '../database';
import { getProfileImageUrl } from '../utils/urlHelpers';
import { ConflictError, BadRequestError, UnauthorizedError } from '../errors';
import { log } from '../config/logger';

/**
 * Registra un nuevo usuario en el sistema.
 *
 * Valida que username, email y password estén presentes (respaldo al middleware Zod).
 * Hashea la contraseña con bcrypt (10 rondas) antes de insertar en BD.
 * Devuelve el usuario creado sin la contraseña.
 *
 * @param req - Request con body validado por `registerSchema` (username, email, password)
 * @param res - Express Response
 * @param next - Manejador de errores de Express
 * @throws {BadRequestError} 400 — Faltan campos (`MISSING_FIELDS`)
 * @throws {ConflictError} 409 — Username o email ya existe (`USER_EXISTS`, PG code 23505)
 * @returns 201 con `{ success, message, user }` — user sin campo password
 */
export const register = async (
  req: BodyRequest<typeof schema_user.registerSchema>,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const { username, email, password } = req.body;

    // Validations (Zod middleware handles most, this is backup)
    if (!username || !email || !password) {
      throw new BadRequestError('Todos los campos son requeridos', 'MISSING_FIELDS');
    }

    const hashedPassword = await bcrypt.hash(password, 10);

    const result = await pool.query(
      'INSERT INTO users (username, email, password) VALUES ($1, $2, $3) RETURNING id, username, email, profile_image, created_at',
      [username, email, hashedPassword]
    );

    const userResponse = {
      ...result.rows[0],
      profile_image: getProfileImageUrl(result.rows[0].profile_image),
    };

    log.auth('Registro exitoso', userResponse.id);

    res.status(201).json({
      success: true,
      message: 'Usuario creado exitosamente',
      user: userResponse,
    });
  } catch (error) {
    // Handle unique constraint violations
    if ((error as Error & { code?: string }).code === '23505') {
      return next(new ConflictError('El usuario o correo ya existe', 'USER_EXISTS'));
    }
    next(error);
  }
};

/** Lo que se cuenta de una entrada. La llave de renovar no va aquí: la web la lleva en su cookie. */
export const enteredBody = (opened: OpenedSession) => ({
  success: true,
  message: 'Login exitoso',
  token: opened.token,
  user: { ...opened.user, profile_image: getProfileImageUrl(opened.user.profile_image) },
  settings: opened.settings,
});

/** La respuesta de una entrada, venga de la contraseña o de una passkey. */
export function sendSession(res: Response, opened: OpenedSession): void {
  setSessionCookies(res, opened.refresh, opened.media, opened.expiresAt, opened.issuedAt);
  log.auth('Login exitoso');
  res.json(enteredBody(opened));
}

/** La contraseña es buena pero falta el código: nada de cookies ni token todavía. */
export function askSecondStep(res: Response, error: SecondStepRequiredError): void {
  const { message, code, ticket, expiresIn } = error;
  res.set('Cache-Control', 'no-store');
  res
    .status(error.statusCode)
    .json({ success: false, error: { message, code }, ticket, expiresIn });
}

export function noteFailedLogin(error: unknown): void {
  if ((error as { code?: string })?.code === 'INVALID_CREDENTIALS') {
    log.security('Intento de login fallido', { reason: 'credentials_invalid' });
  }
}

export function answerRefreshError(res: Response, error: unknown, next: NextFunction): void {
  if ((error as { code?: string })?.code === 'REFRESH_CONFLICT') {
    res.setHeader('Retry-After', '1');
  }
  next(error);
}

export const login = async (
  req: BodyRequest<typeof schema_user.loginSchema>,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const { email, password } = req.body;
    if (!email || !password) {
      throw new BadRequestError('Todos los campos son requeridos', 'MISSING_FIELDS');
    }
    sendSession(res, await sessions.login(email, password));
  } catch (error) {
    if (error instanceof SecondStepRequiredError) {
      askSecondStep(res, error);
      return;
    }
    noteFailedLogin(error);
    next(error);
  }
};
export const refreshAccessToken = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const raw = req.cookies?.refresh_token;
    if (typeof raw !== 'string' || !raw) {
      throw new UnauthorizedError('Refresh token requerido', 'MISSING_REFRESH_TOKEN');
    }
    const result = await sessions.rotate(raw);
    setSessionCookies(res, result.refresh, result.media, result.expiresAt, result.issuedAt);
    res.json({ success: true, message: 'Token renovado exitosamente', token: result.token });
  } catch (error) {
    answerRefreshError(res, error, next);
  }
};
export const logout = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const raw =
      typeof req.cookies?.refresh_token === 'string' ? req.cookies.refresh_token : undefined;
    const bearer = req.headers.authorization?.match(/^Bearer (\S+)$/)?.[1];
    await sessions.logout(raw, bearer);
    clearSessionCookies(res);
    log.auth('Logout exitoso');
    res.json({ success: true, message: 'Logout exitoso' });
  } catch (error) {
    clearSessionCookies(res);
    next(error);
  }
};
