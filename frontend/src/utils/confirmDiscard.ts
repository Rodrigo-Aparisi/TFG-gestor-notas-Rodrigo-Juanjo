import { confirmDialog } from './confirmDialog';
import { tokenStore } from '../services/tokenStore';

interface Draft {
  title: string;
  content: string;
  attachments?: unknown[];
}

/** Antes de tirar una nota a medio escribir se pregunta; si está vacía, no hace falta. */
export const confirmDiscard = async ({ title, content, attachments }: Draft): Promise<boolean> => {
  if (!(title.trim() || content.trim() || attachments?.length)) return true;
  const epoch = tokenStore.epoch();
  const answer = await confirmDialog({
    title: 'Descartar nota',
    message: '¿Descartar la nota? Se perderá lo que has escrito.',
    confirmText: 'Descartar',
    danger: true,
  });
  return answer && epoch === tokenStore.epoch();
};
