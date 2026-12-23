import React, { useRef } from 'react';
import { useLayerFocus } from '../../hooks/useUIEffects';
import { DialogBackdrop } from '../Dialog';
import '../../styles/noteEditor.css';

interface NoteEditorHostProps {
  /** `window`: ventana sobre la página (en el móvil, a pantalla completa). `panel`: al lado de la lista. */
  variant: 'window' | 'panel';
  /** La nota que está abierta: al cerrar, el foco va a su tarjeta. */
  noteId: string;
  label: string;
  onClose: () => void;
  children: React.ReactNode;
}

const cardButton = (id: string) =>
  [...document.querySelectorAll<HTMLElement>('[data-note-id]')]
    .find(card => card.dataset.noteId === id)
    ?.querySelector<HTMLElement>('.note-open') ?? null;

function Frame({ variant, noteId, label, onClose, children }: NoteEditorHostProps) {
  const root = useRef<HTMLDivElement>(null);
  const modal = variant === 'window';
  useLayerFocus(root, true, onClose, modal ? 1 : 0, () => cardButton(noteId), {
    modal,
    preferReturn: true,
  });
  return (
    <div
      ref={root}
      className={`note-editor-${variant}`}
      role="dialog"
      aria-modal={modal || undefined}
      aria-label={label}
      tabIndex={-1}
    >
      {children}
    </div>
  );
}

/** Dónde se ve el editor. El editor es el mismo en todas partes. */
export function NoteEditorHost(props: NoteEditorHostProps) {
  if (props.variant === 'panel') return <Frame key="panel" {...props} />;
  return (
    <DialogBackdrop className="note-editor-backdrop" onClose={props.onClose}>
      <Frame key="window" {...props} />
    </DialogBackdrop>
  );
}
