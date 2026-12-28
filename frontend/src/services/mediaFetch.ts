import { isNativeApp } from './nativeApp';
import { tokenStore } from './tokenStore';

const MEDIA = '/api/media/';

/**
 * Pide al servidor algo de `/api/media`. En el navegador basta con la cookie. La app de iPhone está
 * en otro origen y no la tiene: usa la dirección completa y la llave de la sesión, que no debe
 * salir hacia ningún otro sitio.
 */
export async function mediaFetch(path: string, init: RequestInit = {}): Promise<Response> {
  if (!isNativeApp()) return fetch(path, { credentials: 'same-origin', ...init });
  const server = new URL(import.meta.env.VITE_API_URL);
  const url = new URL(path, server);
  if (url.origin !== server.origin || !url.pathname.startsWith(MEDIA))
    throw new Error('Esa dirección no es una imagen del servidor');
  const epoch = tokenStore.epoch();
  const ask = (token: string | null) => {
    const headers = new Headers(init.headers);
    if (token) headers.set('Authorization', `Bearer ${token}`);
    return fetch(url.href, { ...init, credentials: 'omit', headers });
  };
  const used = tokenStore.get();
  const response = await ask(used);
  // Varias imágenes caducan a la vez: si otra ya ha renovado la llave, basta con usar la nueva.
  const now = tokenStore.get();
  const renewed = now && now !== used && epoch === tokenStore.epoch();
  return response.status === 401 && renewed ? ask(now) : response;
}
