interface Draft {
  title: string;
  content: string;
  attachments?: unknown[];
}

/** Antes de tirar una nota a medio escribir se pregunta; si está vacía, no hace falta. */
export const confirmDiscard = ({ title, content, attachments }: Draft): boolean =>
  !(title.trim() || content.trim() || attachments?.length) ||
  window.confirm('¿Descartar la nota? Se perderá lo que has escrito.');
