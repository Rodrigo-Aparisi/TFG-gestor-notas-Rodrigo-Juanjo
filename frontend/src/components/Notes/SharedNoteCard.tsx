import React from 'react';
import { tokenStore } from '../../services/tokenStore';
import { SharedNote } from '../../types';
import { confirmDialog } from '../../utils/confirmDialog';
import { ActionMenuItem } from '../ActionMenu';
import NoteTile from './NoteTile';

/** Las imágenes de una nota compartida, solo si quien la comparte las ha incluido. */
export const sharedImages = (note: SharedNote) =>
  note.include_images === true ? (note.images ?? []) : [];

export const sharedCaption = (note: SharedNote) => (
  <>
    <span className="shared-by">Compartida por: {note.shared_by || 'Desconocido'}</span>
    {note.can_edit === true && <span className="edit-indicator">Editable</span>}
  </>
);

/** Lo que se puede hacer con una nota compartida, desde su tarjeta o desde el editor. */
export function sharedMenu(
  note: SharedNote,
  onLeave: (noteId: string) => Promise<boolean>,
  onExport: (format: string, noteId: string) => void
): ActionMenuItem[] {
  const leave = async () => {
    const epoch = tokenStore.epoch();
    const accepted = await confirmDialog({
      title: 'Dejar de recibir nota',
      message: '¿Dejar de recibir esta nota?',
      confirmText: 'Dejar de recibir',
      danger: true,
    });
    if (accepted && epoch === tokenStore.epoch()) await onLeave(note.id);
  };
  return [
    { label: 'Imprimir / PDF', onSelect: () => onExport('pdf', note.id) },
    { label: 'Descargar TXT', onSelect: () => onExport('txt', note.id) },
    { label: 'Dejar de recibir esta nota', danger: true, onSelect: () => void leave() },
  ];
}

interface SharedNoteCardProps {
  note: SharedNote;
  onOpen: (id: string) => void;
  onLeave: (noteId: string) => Promise<boolean>;
  onExport: (format: string, noteId: string) => void;
}

const SharedNoteCard: React.FC<SharedNoteCardProps> = ({ note, onOpen, onLeave, onExport }) => (
  <NoteTile
    note={note}
    scope="shared"
    onOpen={onOpen}
    image={sharedImages(note)[0]}
    background={note.color}
    footer={sharedCaption(note)}
    menu={sharedMenu(note, onLeave, onExport)}
  />
);

export default SharedNoteCard;
