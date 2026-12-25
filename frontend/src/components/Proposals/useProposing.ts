import { useState } from 'react';
import { useProposals } from '../../contexts/ProposalsContext';
import type { MyProposal, NoteNow, NoteText } from '../../services/proposals';
import { confirmDialog } from '../../utils/confirmDialog';

/** Lo que hace falta saber de la nota, compartida o de un grupo. */
type Note = { id: string; title: string; content: string | null; version?: number };
type Fields = NoteText & { reason: string };

/** Lo que se lleva escrito para proponer. */
export interface Writing extends Fields {
  /** Como estaba al empezar: sin nada distinto no hay qué enviar ni qué perder. */
  from: Fields;
  /** La versión de la nota que se tenía delante. */
  version: number;
  /** La nota de ahora, si un choque la ha traído. */
  now?: NoteNow;
}

const start = (note: Note, waiting?: MyProposal): Writing => {
  const from = {
    title: (waiting ? waiting.title : note.title) ?? '',
    content: (waiting ? waiting.content : note.content) ?? '',
    reason: waiting?.reason ?? '',
  };
  return { ...from, from, version: waiting?.base?.version ?? note.version ?? 1 };
};

export const isTyped = ({ from, title, content, reason }: Writing) =>
  title !== from.title || content !== from.content || reason !== from.reason;

/** Proponer un cambio en una nota en vez de hacerlo: lo que espera, lo escrito y si se ve. */
export function useProposing(note: Note) {
  const { mine, writing } = useProposals();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<Writing>();
  const kept = writing.get(note.id) as Writing | undefined;
  const waiting = mine?.find(({ state, note: of }) => state === 'waiting' && of?.id === note.id);

  const keep = (next: Writing) => {
    writing.set(note.id, next);
    setDraft(next);
  };
  const close = () => {
    writing.delete(note.id);
    setOpen(false);
  };
  return {
    waiting,
    /** Lo escrito antes sigue sin enviar. */
    unsent: !!kept && isTyped(kept),
    /** Con la que espere a la vista, para no sustituirla sin saberlo. */
    ready: !!mine,
    draft: open ? draft : undefined,
    /** `from`: la nota como ha quedado, si se acaba de guardar. */
    begin: (from = note) => {
      // Lo guardado sin nada escrito puede ser de una nota que ya ha cambiado: se empieza de nuevo.
      keep(kept && isTyped(kept) ? kept : start(from, waiting));
      setOpen(true);
    },
    change: (fields: Partial<Writing>) => {
      const now = writing.get(note.id) as Writing | undefined;
      // Si ya se ha descartado, una respuesta que llega tarde no lo trae de vuelta.
      if (now) keep({ ...now, ...fields });
    },
    close,
    /** Salir sin enviar: con algo escrito, pregunta antes. */
    leave: async () => {
      if (
        open &&
        draft &&
        isTyped(draft) &&
        !(await confirmDialog({
          title: 'Descartar la propuesta',
          message: 'Lo que has escrito no se ha enviado y se perderá.',
          confirmText: 'Descartar',
          danger: true,
        }))
      )
        return false;
      if (open) close();
      return true;
    },
  };
}
export type Proposing = ReturnType<typeof useProposing>;
