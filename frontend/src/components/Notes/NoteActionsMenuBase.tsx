import { LocalIcon } from '../LocalIcon';
import { ActionMenu } from '../ActionMenu';
import React from 'react';

export interface NoteActionsMenuBaseProps {
  noteId?: string;
  isNewNote?: boolean;
  onExport: (format: string, noteId?: string) => void;
  onInsertList: (noteId: string, type: 'bullet' | 'number', isNewNote?: boolean) => void;
  onImageUpload?: () => void;
  closeAfterAction?: boolean;
}

const NoteActionsMenuBase: React.FC<NoteActionsMenuBaseProps> = ({
  noteId = '',
  isNewNote = false,
  onExport,
  onInsertList,
  onImageUpload,
}) => (
  <div className="note-actions-menu" onClick={event => event.stopPropagation()}>
    <div className="menu-grid">
      <ActionMenu
        label="Listas"
        icon={<LocalIcon className="fas fa-list" />}
        items={[
          { label: 'Lista con viñetas', onSelect: () => onInsertList(noteId, 'bullet', isNewNote) },
          { label: 'Lista numerada', onSelect: () => onInsertList(noteId, 'number', isNewNote) },
        ]}
      />
      {!isNewNote && (
        <ActionMenu
          label="Exportar"
          icon={<LocalIcon className="fas fa-file-export" />}
          items={[
            { label: 'Imprimir / PDF', onSelect: () => onExport('pdf', noteId) },
            { label: 'TXT', onSelect: () => onExport('txt', noteId) },
          ]}
        />
      )}
      {onImageUpload && (
        <button
          type="button"
          className="list-button"
          onClick={onImageUpload}
          title="Insertar imagen"
          aria-label="Insertar imagen"
        >
          <LocalIcon className="fas fa-image" />
        </button>
      )}
    </div>
  </div>
);
export default NoteActionsMenuBase;
