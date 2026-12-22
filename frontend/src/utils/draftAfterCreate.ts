import type { Attachment } from '../services/attachments';
import { isEmptyDraft } from './confirmDiscard';

interface BoxDraft {
  title: string;
  content: string;
  images?: string[];
  attachments?: Attachment[];
}

export const KEPT_DRAFT_MESSAGE = 'Nota creada. Lo que has escrito después sigue en la caja.';

/**
 * Lo escrito en la caja mientras se creaba la nota, sin los adjuntos que ya son suyos.
 * Es null si no hay nada nuevo y la caja se puede vaciar.
 */
export function draftAfterCreate<T extends BoxDraft>(sent: T, latest: T): T | null {
  const used = new Set(sent.attachments?.map(attachment => attachment.id));
  const attachments = latest.attachments?.filter(attachment => !used.has(attachment.id));
  const same = latest.title === sent.title && latest.content === sent.content;
  if (same && !attachments?.length) return null;
  const images = latest.images?.filter(url => !sent.images?.includes(url));
  const rest = { ...latest, attachments, images };
  return isEmptyDraft(rest) ? null : rest;
}
