import { confirmDialog } from './confirmDialog';
import { tokenStore } from '../services/tokenStore';

export interface Draft {
  title: string;
  content: string;
  attachments?: unknown[];
}

export const isEmptyDraft = ({ title, content, attachments }: Draft) =>
  !(title.trim() || content.trim() || attachments?.length);

/** Antes de tirar una nota a medio escribir se pregunta; si está vacía, no hace falta. */
export const confirmDiscard = async (draft: Draft): Promise<boolean> => {
  if (isEmptyDraft(draft)) return true;
  const epoch = tokenStore.epoch();
  const answer = await confirmDialog({
    title: 'Descartar nota',
    message: '¿Descartar la nota? Se perderá lo que has escrito.',
    confirmText: 'Descartar',
    danger: true,
  });
  return answer && epoch === tokenStore.epoch();
};
