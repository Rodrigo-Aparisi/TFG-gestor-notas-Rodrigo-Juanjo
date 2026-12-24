import { getErrorCode } from '../utils/errorMessages';
import api from './api';
import { descriptorUrl } from '../utils/mediaDescriptor';
export interface Attachment {
  id: string;
  width: number;
  height: number;
  type: string;
  url: string;
}
export interface AttachmentTarget {
  kind: 'personal' | 'group' | 'profile';
  id?: string;
  groupId?: string;
}
const base = (t: AttachmentTarget) =>
  t.kind === 'profile'
    ? '/account'
    : t.kind === 'group'
      ? `/user-groups/${t.groupId}/notes/${t.id}`
      : `/notes/${t.id}`;
export const attachments = {
  async upload(t: AttachmentTarget, file: Blob, timeout?: number): Promise<Attachment> {
    const form = new FormData();
    form.append('image', file);
    const route =
      t.kind === 'profile'
        ? '/account/upload-profile-image'
        : t.kind === 'group'
          ? `/user-groups/${t.groupId}/notes/upload-image`
          : '/notes/upload-image';
    const r = await api.post(route + (t.id ? '?noteId=' + encodeURIComponent(t.id) : ''), form, {
      headers: { 'Content-Type': undefined },
      timeout,
    });
    const a = r.data.attachment as Attachment;
    if (!descriptorUrl(a)) throw new Error('ATTACHMENT_TEMPORARY');
    return a;
  },
  async add(
    t: AttachmentTarget,
    id: string,
    ...options: [{ timeout: number }?]
  ): Promise<Attachment[]> {
    return (await api.post(base(t) + '/attachments', { attachmentId: id }, ...options)).data.items;
  },
  async remove(t: AttachmentTarget, id: string) {
    await api.delete(base(t) + '/attachments/' + encodeURIComponent(id));
  },
  async discard(id: string) {
    await api.delete('/attachments/pending/' + encodeURIComponent(id));
  },
};
export function attachmentMessage(error: unknown): string {
  const code = getErrorCode(error);
  const messages: Record<string, string> = {
    ATTACHMENT_FORMAT: 'Formato de imagen inválido',
    ATTACHMENT_LIMIT: 'Límite de imagen o adjuntos alcanzado',
    ATTACHMENT_QUOTA: 'Cuota de almacenamiento agotada',
    ATTACHMENT_EXPIRED: 'La imagen pendiente ha caducado. Vuelve a subirla',
    ATTACHMENT_DENIED: 'No tienes permiso para cambiar estas imágenes',
  };
  return typeof code === 'string' && Object.prototype.hasOwnProperty.call(messages, code)
    ? messages[code]
    : 'Fallo temporal. Inténtalo de nuevo';
}
