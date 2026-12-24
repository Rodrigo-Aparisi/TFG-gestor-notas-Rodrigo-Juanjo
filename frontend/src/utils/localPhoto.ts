/**
 * La dirección de una foto que aún está solo en este teléfono. No es una dirección de internet:
 * nunca se pide al servidor ni puede venir de él.
 */
const PREFIX = 'olympus-photo:';
const LOCAL = /^olympus-photo:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export const photoUrl = (id: string) => PREFIX + id;
export const isPhotoUrl = (url: unknown): boolean => typeof url === 'string' && LOCAL.test(url);
/** El id de la foto, si la dirección es de una de este teléfono. */
export const photoIdOf = (url: string): string | undefined =>
  isPhotoUrl(url) ? url.slice(PREFIX.length) : undefined;
