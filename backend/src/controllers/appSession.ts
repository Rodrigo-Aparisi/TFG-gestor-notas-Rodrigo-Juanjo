import { NextFunction, Request, Response } from 'express';
import { log } from '../config/logger';
import { UnauthorizedError } from '../errors';
import { SecondStepRequiredError } from '../secondStep/check';
import { sessions } from '../services/sessions';
import { answerRefreshError, askSecondStep, enteredBody, noteFailedLogin } from './auth.controller';

/**
 * Las rutas de sesión de la app de iPhone. Hacen lo mismo que las de la web, pero la llave de
 * renovar va en el cuerpo, porque la app la guarda en el llavero: ni ponen ni leen cookies.
 */
const keyOf = (req: Request): string | undefined => {
  const refresh: unknown = req.body?.refresh;
  return typeof refresh === 'string' && refresh ? refresh : undefined;
};

export const appLogin = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const opened = await sessions.login(req.body.email, req.body.password, true);
    log.auth('Login exitoso');
    res.json({ ...enteredBody(opened), refresh: opened.refresh });
  } catch (error) {
    if (error instanceof SecondStepRequiredError) {
      askSecondStep(res, error);
      return;
    }
    noteFailedLogin(error);
    next(error);
  }
};

export const appSecondStep = async (req: Request, res: Response): Promise<void> => {
  const opened = await sessions.finishLogin(req.body.ticket, req.body.code, true);
  log.auth('Login exitoso');
  res.json({ ...enteredBody(opened), refresh: opened.refresh });
};

export const appRefresh = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const raw = keyOf(req);
    if (!raw) {
      throw new UnauthorizedError('Refresh token requerido', 'MISSING_REFRESH_TOKEN');
    }
    const { token, refresh } = await sessions.rotate(raw, true);
    res.json({ success: true, message: 'Token renovado exitosamente', token, refresh });
  } catch (error) {
    answerRefreshError(res, error, next);
  }
};

export const appLogout = async (req: Request, res: Response): Promise<void> => {
  await sessions.logout(keyOf(req), undefined, true);
  log.auth('Logout exitoso');
  res.json({ success: true, message: 'Logout exitoso' });
};
