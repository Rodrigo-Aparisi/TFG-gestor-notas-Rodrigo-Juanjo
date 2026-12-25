import React, { useEffect, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { useAuth } from '../../contexts/AuthContext';
import { NoteDrafts } from '../../hooks/useNoteDrafts';
import { CloseNote, draftStore, isNewNoteId } from '../../services/draftStore';
import { GroupMember, GroupNote } from '../../types';
import { useNoteLinks } from '../../hooks/useNoteLinks';
import { useOpenOwnNote } from '../../hooks/useOpenNote';
import { noteTitle } from '../../utils/noteTitle';
import { NoteEditor } from '../Notes/NoteEditor';
import { NoteEditorHost } from '../Notes/NoteEditorHost';
import { ownerName } from '../Proposals/proposalText';
import { ProposeBar, ProposeChange } from '../Proposals/ProposeChange';
import { useProposing } from '../Proposals/useProposing';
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

/** Una nota de un grupo, abierta. Sin permiso para editarla, solo se lee; proponer puede cualquiera. */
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
  const { user } = useAuth();
  const [uploading, setUploading] = useState(false);
  const saved = !isNewNoteId(note.id);
  const editable = !saved || note.can_edit === true;
  const text = {
    title: drafts.valueOf(note, 'title'),
    content: drafts.valueOf(note, 'content'),
  };

  const proposing = useProposing(note);
  const { draft, waiting, unsent, ready } = proposing;
  const others = members.filter(({ user_id }) => user_id !== user?.id);
  const creator = others.find(({ user_id }) => user_id === note.user_id);
  // Nadie decide la suya: hace falta otra persona que pueda editar la nota.
  const canPropose = saved && (!!creator || others.some(({ role }) => role !== 'member'));
  const decides = ownerName({
    owner: creator?.username ?? null,
    group: { id: note.group_id, name: groupName },
  });
  const proposed = useRef(false);
  if (draft) proposed.current = true;
  const leave = async () => {
    if (await proposing.leave()) onClose();
  };
  /** Lo escrito en la nota se guarda antes: ni se pierde ni se cuela en la propuesta. */
  const propose = async () => {
    const entry = () => draftStore.get(drafts.keyOf(note.id));
    const failed = () => ['error', 'conflict'].includes(drafts.state(note.id));
    do await drafts.commit(note);
    while (!failed() && Object.keys(entry()?.fields ?? {}).length);
    if (failed()) {
      toast.error(
        'No se ha podido guardar lo que has escrito. Guárdalo antes de proponer un cambio.'
      );
      return;
    }
    proposing.begin({
      id: note.id,
      title: drafts.valueOf(note, 'title'),
      content: drafts.valueOf(note, 'content'),
      version: Math.max(note.version ?? 1, entry()?.base.version ?? 1),
    });
  };
  const bar = canPropose && (!editable || !!waiting || unsent);
  const inMenu = canPropose && !bar && ready && !!(text.title + text.content).trim();
  useEffect(() => {
    // Desde el menú no queda botón al que volver: el foco va a la nota.
    if (!draft && proposed.current && document.activeElement === document.body)
      document.querySelector<HTMLElement>('.note-editor')?.focus();
  }, [draft]);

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
      label={saved ? `Nota: ${noteTitle(text)}` : 'Nueva nota'}
      onClose={draft ? () => void leave() : onClose}
    >
      {draft ? (
        <ProposeChange
          place="group"
          noteId={note.id}
          owner={decides}
          draft={draft}
          proposing={proposing}
        />
      ) : (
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
              ? {
                  path: `user-groups/${note.group_id}/notes/${note.id}`,
                  onNote: onRestored,
                  me: user?.username,
                }
              : undefined
          }
          menu={[
            ...(inMenu ? [{ label: 'Proponer un cambio', onSelect: () => void propose() }] : []),
            ...(saved ? groupNoteMenu(note, onExport, onDelete) : []),
          ]}
          below={
            bar && (
              <ProposeBar
                owner={decides}
                proposing={editable ? { ...proposing, begin: () => void propose() } : proposing}
                focus={proposed.current}
              />
            )
          }
        />
      )}
    </NoteEditorHost>
  );
};

export default GroupEditor;
