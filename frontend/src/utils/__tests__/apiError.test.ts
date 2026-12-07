import { toApiError } from '../apiError';
import { sessionClosedError } from '../../services/tokenStore';

describe('toApiError', () => {
  // El interceptor rechaza con este error cuando un logout cerró la sesión durante el refresh:
  // no lleva status, así que los manejadores de 401 (useNotes) no lo toman por sesión caducada.
  it('does not give an obsolete-session error an HTTP status', () => {
    const apiError = toApiError(sessionClosedError());

    expect(apiError.status).toBeUndefined();
    expect(apiError.message).toBe('La sesión se cerró durante el refresh');
  });
});
