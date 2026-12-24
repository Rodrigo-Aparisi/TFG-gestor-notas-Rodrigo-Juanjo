import { viewableUrl } from './mediaDescriptor';
/**
 * Image utilities for handling profile images and uploads
 */

/** Acepta únicamente rutas relativas de medios autorizados. */
export const getFullImageUrl = (url: string | undefined): string => {
  try {
    return viewableUrl(url);
  } catch {
    return '';
  }
};
