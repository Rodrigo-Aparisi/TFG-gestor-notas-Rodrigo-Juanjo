import React, { useState } from 'react';
import { NoteDrafts } from '../../hooks/useNoteDrafts';
import { CloseNote, isNewNoteId } from '../../services/draftStore';
import { GroupMember, GroupNote } from '../../types';
import { useNoteLinks } from '../../hooks/useNoteLinks';
import { useOpenOwnNote } from '../../hooks/useOpenNote';
import { noteTitle } from '../../utils/noteTitle';
import { NoteEditor } from '../Notes/NoteEditor';
import { NoteEditorHost } from '../Notes/NoteEditorHost';
import { groupNoteCaption, groupNoteMenu } from './GroupNotesGrid';

interface GroupEditorProps {
  note: GroupNote;
  /** No cambia mientras la nota está abierta, aunque al crearse cambie su id. */
  editorKey: string;
  groupName: string;
  members: GroupMember[];
  drafts: NoteDrafts<GroupNote>;
  closing: CloseNote;
  onClose: () => void;
  onAddImage: (note: GroupNote, file: File) => Promise<void>;
  onDeleteImage: (noteId: string, attachmentId: string) => Promise<void>;
  onTogglePin: (id: string) => void;
  onExport: (format: string, id: string) => void;
  onDelete: (id: string) => void;
  /** Al recuperar una versión del historial. */
  onRestored: (note: GroupNote) => void;
}

/** Una nota de un grupo, abierta. Sin permiso para editarla, solo se lee. */
const GroupEditor: React.FC<GroupEditorProps> = ({
  note,
  editorKey,
  groupName,
  members,
  drafts,
  closing,
  onClose,
  onAddImage,
  onDeleteImage,
  onTogglePin,
  onExport,
  onDelete,
  onRestored,
}) => {
  useNoteLinks();
  const openOwnNote = useOpenOwnNote();
  const [uploading, setUploading] = useState(false);
  const saved = !isNewNoteId(note.id);
  const editable = !saved || note.can_edit === true;
  const addImage = async (file: File) => {
    setUploading(true);
    try {
      await onAddImage(note, file);
    } finally {
      setUploading(false);
    }
  };

  return (
    <NoteEditorHost
      variant="window"
      noteId={note.id}
      label={
        saved
          ? `Nota: ${noteTitle({
              title: drafts.valueOf(note, 'title'),
              content: drafts.valueOf(note, 'content'),
            })}`
          : 'Nueva nota'
      }
      onClose={onClose}
    >
      <NoteEditor
        key={editorKey}
        note={note}
        drafts={drafts}
        closing={closing}
        onClose={onClose}
        onOpenLink={openOwnNote}
        members={editable ? members : undefined}
        readOnly={!editable}
        caption={saved ? `${groupName} · ${groupNoteCaption(note)}` : groupName}
        images={note.attachments}
        onAddImage={editable ? file => void addImage(file) : undefined}
        onDeleteImage={editable ? image => void onDeleteImage(note.id, image) : undefined}
        uploading={uploading}
        pinned={note.is_pinned}
        onTogglePin={saved && editable ? () => onTogglePin(note.id) : undefined}
        history={
          saved && editable
            ? { path: `user-groups/${note.group_id}/notes/${note.id}`, onNote: onRestored }
            : undefined
        }
        menu={saved ? groupNoteMenu(note, onExport, onDelete) : []}
      />
    </NoteEditorHost>
  );
};

export default GroupEditor;
