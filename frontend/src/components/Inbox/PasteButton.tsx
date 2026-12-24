import { useState } from 'react';
import { FaPaste } from 'react-icons/fa';
import type { InboxActions } from '../../hooks/useInbox';
import Dialog from '../Dialog';

/** Guarda en la bandeja lo que se haya copiado en otra app. */
export function PasteButton({ onPaste }: { onPaste: InboxActions['paste'] }) {
  const [busy, setBusy] = useState(false);
  const [nothing, setNothing] = useState(false);
  const paste = async () => {
    setBusy(true);
    try {
      if ((await onPaste()) === 'empty') setNothing(true);
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <button type="button" className="inbox-paste" disabled={busy} onClick={() => void paste()}>
        <FaPaste aria-hidden />
        Pegar
      </button>
      {nothing && (
        <Dialog sheet title="Nada que pegar" onClose={() => setNothing(false)}>
          <p>Copia antes un texto, un enlace o una foto en otra app y vuelve aquí.</p>
          <button
            type="button"
            className="btn-primary"
            data-autofocus=""
            onClick={() => setNothing(false)}
          >
            Entendido
          </button>
        </Dialog>
      )}
    </>
  );
}
