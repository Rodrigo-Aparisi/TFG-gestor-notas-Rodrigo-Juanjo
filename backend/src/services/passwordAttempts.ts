import { validateRateLimitEnv } from '../config/env';
import { TooManyRequestsError } from '../errors/AppError';

/**
 * Tope de contraseñas falladas con la sesión abierta. Uno por cuenta para todo lo que vuelve a
 * pedirla, con el máximo y la ventana del login pero aparte: agotarlo aquí no impide entrar.
 */
export function createPasswordAttempts(
  source: NodeJS.ProcessEnv = process.env,
  now: () => number = Date.now
) {
  const { RATE_LIMIT_LOGIN_MAX: max, RATE_LIMIT_LOGIN_MS: ms } = validateRateLimitEnv(source);
  const failed = new Map<string, { count: number; until: number }>();
  return async (userId: string, matches: () => Promise<boolean>): Promise<boolean> => {
    const at = now();
    for (const [id, { until }] of failed) {
      if (until <= at) {
        failed.delete(id);
      }
    }
    const held = failed.get(userId) ?? { count: 0, until: at + ms };
    if (held.count >= max) {
      throw new TooManyRequestsError(
        'Demasiados intentos con la contraseña. Inténtalo más tarde.',
        Math.max(1, Math.ceil((held.until - at) / 1000)),
        'RATE_LIMITED'
      );
    }
    // Se apunta antes de comparar: si no, muchas peticiones a la vez pasarían todas.
    held.count++;
    failed.set(userId, held);
    const right = await matches();
    if (right) {
      held.count--;
    }
    return right;
  };
}

export const checkPassword = createPasswordAttempts();
