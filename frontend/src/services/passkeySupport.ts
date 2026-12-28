import { browserSupportsWebAuthn, WebAuthnAbortService } from '@simplewebauthn/browser';
import { installApp } from './installApp';

let answer: Promise<boolean> | undefined;

/** Si el servidor las tiene encendidas. Se pregunta una vez por carga de la página. */
export function passkeysOn(): Promise<boolean> {
  answer ??= fetch(`${import.meta.env.VITE_API_URL}/auth/passkey`).then(
    ({ status }) => {
      // Un fallo del servidor no es un no: la próxima vez se vuelve a preguntar
      if (status !== 204 && status !== 404) answer = undefined;
      return status === 204;
    },
    () => {
      answer = undefined;
      return false;
    }
  );
  return answer;
}

/** Si aquí se puede entrar o crear una. La app del iPhone espera a probarse en uno. */
export const canUsePasskeys = () =>
  browserSupportsWebAuthn() && !(installApp.installed() && installApp.way() === 'apple');

/** La ventana del navegador para la passkey. `null` si la persona no quiso o `signal` la cerró. */
export async function ceremony<T>(
  start: () => Promise<T>,
  signal?: AbortSignal
): Promise<T | null> {
  if (signal?.aborted) return null;
  const stop = () => WebAuthnAbortService.cancelCeremony();
  signal?.addEventListener('abort', stop, { once: true });
  try {
    return await start();
  } catch (error) {
    const { name } = error as Error;
    if (name === 'NotAllowedError' || name === 'AbortError') return null;
    throw error;
  } finally {
    signal?.removeEventListener('abort', stop);
  }
}
