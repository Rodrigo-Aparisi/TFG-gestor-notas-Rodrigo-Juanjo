import { getErrorStatus } from '../../utils/errorMessages';
import { isNativeApp } from '../nativeApp';
import { isRefreshTimeout, isSessionClosedError } from '../tokenStore';

/** Si esta ventana trabaja con la copia del teléfono. Lo cambia solo `phone.ts`. */
export const phoneSession = { active: false };

/**
 * Si no poder renovar la sesión la da por terminada. Que el servidor tarde no la termina nunca. Con
 * copia en el teléfono, solo cuando lo dice él: quedarse sin cobertura no puede sacar a nadie de sus
 * notas. En la app de iPhone, con copia o sin ella, solo un 401: es lo único que tira la llave.
 */
export const endsSession = (error: unknown): boolean => {
  if (isRefreshTimeout(error)) return false;
  const status = getErrorStatus(error);
  if (isNativeApp()) return status === 401;
  if (!phoneSession.active) return true;
  return status === 401 || status === 403;
};

/** Si, sin copia en el teléfono, no se sabe si la sesión sigue viva: hay que volver a preguntarlo. */
export const leavesUnconfirmed = (error: unknown): boolean =>
  !phoneSession.active && isRefreshTimeout(error);

/** Si la petición no ha llegado a tener respuesta de la aplicación. */
export const unanswered = (error: unknown): boolean => {
  if (isSessionClosedError(error)) return false;
  const status = getErrorStatus(error);
  return status === undefined || [408, 425, 429, 502, 503, 504].includes(status);
};
