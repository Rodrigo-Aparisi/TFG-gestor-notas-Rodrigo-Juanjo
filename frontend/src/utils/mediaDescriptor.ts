import { isPhotoUrl } from './localPhoto';

const id = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const route = new RegExp(
  `^/api/media/(?:notes|group-notes|profiles|pending)/${id}/attachments/${id}$`,
  'i'
);
export function mediaPath(value: unknown): string {
  if (typeof value !== 'string' || !route.test(value)) throw new Error('Imagen no permitida');
  return value;
}
/** Lo que se puede pintar: una imagen del servidor o una foto del teléfono sin subir. */
export function viewableUrl(value: unknown): string {
  return typeof value === 'string' && isPhotoUrl(value) ? value : mediaPath(value);
}
export function descriptorUrl(value: unknown): string {
  if (!value || typeof value !== 'object') throw new Error('Imagen no permitida');
  const a = value as Record<string, unknown>,
    url = mediaPath(a.url);
  if (
    !['image/png', 'image/jpeg', 'image/webp'].includes(String(a.type)) ||
    !Number.isInteger(a.width) ||
    Number(a.width) <= 0 ||
    !Number.isInteger(a.height) ||
    Number(a.height) <= 0 ||
    typeof a.id !== 'string' ||
    !url.endsWith('/' + a.id)
  )
    throw new Error('Imagen no permitida');
  return url;
}
export function acceptMedia(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(acceptMedia);
  if (!value || typeof value !== 'object') return value;
  const row = value as Record<string, unknown>;
  const out = Object.fromEntries(Object.entries(row).map(([k, v]) => [k, acceptMedia(v)]));
  if ('images' in row || 'attachments' in row)
    out.images = Array.isArray(row.attachments)
      ? row.attachments.flatMap(a => {
          try {
            return [descriptorUrl(a)];
          } catch {
            return [];
          }
        })
      : [];
  if ('profile_image' in row || 'profile_attachment' in row) {
    try {
      out.profile_image = descriptorUrl(row.profile_attachment);
    } catch {
      out.profile_image = null;
    }
  }
  return out;
}
