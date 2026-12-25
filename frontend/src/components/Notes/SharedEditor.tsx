import React, { useRef } from 'react';
import { CloseNote } from '../../services/draftStore';
import { NoteDrafts } from '../../hooks/useNoteDrafts';
import { SharedNote } from '../../types';
import { useNoteLinks } from '../../hooks/useNoteLinks';
import { useOpenOwnNote } from '../../hooks/useOpenNote';
import { noteTitle } from '../../utils/noteTitle';
import { ProposeBar, ProposeChange } from '../Proposals/ProposeChange';
import { useProposing } from '../Proposals/useProposing';
import { NoteEditor } from './NoteEditor';
import { NoteEditorHost } from './NoteEditorHost';
import { sharedCaption, sharedImages, sharedMenu } from './SharedNoteCard';

/** Una nota de otra persona se guarda como quede: vaciarla no la borra. */
const closing: CloseNote = { hasImages: () => true, trash: async () => undefined };

interface SharedEditorProps {
  note: SharedNote;
  drafts: NoteDrafts<SharedNote>;
  onClose: () => void;
  onLeave: (noteId: string) => Promise<boolean>;
  onExport: (format: string, noteId: string) => void;
}

/** Una nota que otra persona comparte conmigo, abierta. */
const SharedEditor: React.FC<SharedEditorProps> = ({
  note,
  drafts,
  onClose,
  onLeave,
  onExport,
}) => {
  useNoteLinks();
  const openOwnNote = useOpenOwnNote();
  const readOnly = note.can_edit !== true;
  const proposing = useProposing(note);
  const { draft } = proposing;
  const proposed = useRef(false);
  if (draft) proposed.current = true;
  const leave = async () => {
    if (await proposing.leave()) onClose();
  };
  return (
    <NoteEditorHost
      variant="window"
      noteId={note.id}
      label={`Nota: ${noteTitle({
        title: drafts.valueOf(note, 'title'),
        content: drafts.valueOf(note, 'content'),
      })}`}
      onClose={draft ? () => void leave() : onClose}
    >
      {draft ? (
        <ProposeChange
          place="shared"
          noteId={note.id}
          owner={note.shared_by}
          draft={draft}
          proposing={proposing}
        />
      ) : (
        <NoteEditor
          key={note.id}
          note={note}
          drafts={drafts}
          closing={closing}
          onClose={onClose}
          onOpenLink={openOwnNote}
          readOnly={readOnly}
          caption={sharedCaption(note)}
          images={sharedImages(note).map(url => ({ id: url.slice(url.lastIndexOf('/') + 1), url }))}
          imagesHidden={!note.include_images}
          menu={sharedMenu(note, onLeave, onExport)}
          below={
            readOnly && (
              <ProposeBar owner={note.shared_by} proposing={proposing} focus={proposed.current} />
            )
          }
        />
      )}
    </NoteEditorHost>
  );
};

export default SharedEditor;
