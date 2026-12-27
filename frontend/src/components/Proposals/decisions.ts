import { useEffect, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { useNavigate } from 'react-router-dom';
import { useProposals } from '../../contexts/ProposalsContext';
import { phone } from '../../services/offline/phone';
import {
  Accepted,
  NoteNow,
  noteInConflict,
  Proposal,
  proposalService,
} from '../../services/proposals';
import { isSessionClosedError } from '../../services/tokenStore';
import { undoToast } from '../../services/undoToast';
import { notesRestored } from '../../services/undoTrash';
import { getErrorCode, getRequestErrorMessage } from '../../utils/errorMessages';

export const UNDO_FAILED = 'No se ha podido deshacer. Inténtalo de nuevo.';
const DONE = { note: 'Nota guardada', change: 'Nota cambiada', reminder: 'Recordatorio puesto' };

async function undo({ id, kind }: Proposal): Promise<string> {
  try {
    await proposalService.undo(id);
  } catch (error) {
    if (getErrorCode(error) === 'NOTE_CONFLICT')
      throw new Error('No se ha deshecho: la nota ha cambiado después.');
    throw error;
  }
  return kind === 'note' ? 'Deshecho: la nota está en la papelera' : 'Deshecho';
}

/** Deshacer algo hecho y contárselo a las pantallas que lo enseñan. */
export function useUndo() {
  const { reload } = useProposals();
  const refresh = () => {
    void reload();
    notesRestored();
    // La copia del dispositivo se entera ahora, sin esperar a su próxima vuelta.
    void phone.state().sync?.request();
  };
  return { refresh, undo };
}

/** Aceptar o rechazar la que se está mirando. Si falla, la pantalla se queda como estaba. */
export function useDecision(
  proposal: Proposal,
  onConflict?: (note: NoteNow) => void,
  onFolderGone?: () => void
) {
  const navigate = useNavigate();
  const { refresh } = useUndo();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  /** Ya no espera: no hay nada que decidir. */
  const [over, setOver] = useState(false);
  const here = useRef(false);
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
    };
  }, []);

  const decide = async (work: () => Promise<unknown>, done: () => void) => {
    setBusy(true);
    setError('');
    try {
      await work();
    } catch (failure) {
      if (isSessionClosedError(failure)) return;
      // Ya no se mira: lo que ha pasado sale en la lista, y al volver a entrar puede haber otro texto.
      if (!here.current) {
        refresh();
        return;
      }
      const note = noteInConflict(failure);
      if (note && onConflict) {
        onConflict(note);
        setError(
          'La nota ha cambiado mientras la mirabas. No se ha guardado nada: míralo otra vez.'
        );
      } else {
        const code = getErrorCode(failure);
        if (code === 'PROPOSAL_DECIDED' || code === 'PROPOSAL_NOT_FOUND') {
          setOver(true);
          refresh();
        }
        if (code === 'PROPOSAL_FOLDER_CHANGED') {
          onFolderGone?.();
          refresh();
        }
        setError(getRequestErrorMessage(failure, 'No se ha podido guardar. Inténtalo de nuevo.'));
      }
      setBusy(false);
      return;
    }
    done();
    refresh();
    if (here.current) navigate('/proposals', { replace: true });
  };

  return {
    busy,
    error,
    over,
    accept: (body: Accepted) =>
      decide(
        () => proposalService.accept(proposal.id, body),
        () =>
          undoToast({
            id: 'undo-proposal',
            text: DONE[proposal.kind],
            undo: () => undo(proposal),
            failed: UNDO_FAILED,
            after: refresh,
          })
      ),
    reject: () =>
      decide(
        () => proposalService.reject(proposal.id),
        () => toast.success('Propuesta rechazada')
      ),
  };
}

/** Lo que la persona ha escrito, por propuesta: sigue ahí al volver a la lista y entrar otra vez. */
export type Drafts = Map<string, unknown>;
export function useDraft<T>(drafts: Drafts, id: string, first: () => T) {
  const [draft, setDraft] = useState<T>(() => (drafts.has(id) ? (drafts.get(id) as T) : first()));
  const keep = (next: T) => {
    drafts.set(id, next);
    setDraft(next);
  };
  return [draft, keep] as const;
}
