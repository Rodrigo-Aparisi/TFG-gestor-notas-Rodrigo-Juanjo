import React from 'react';
import { CloseNote, isNewNoteId } from '../../services/draftStore';
import { phone } from '../../services/offline/phone';
import { NoteDrafts } from '../../hooks/useNoteDrafts';
import type { NoteRemindersData } from '../../hooks/useNoteReminders';
import { Note } from '../../types';
import { noteTitle } from '../../utils/noteTitle';
import { usePhone } from '../../hooks/usePhone';
import { useFolders } from '../../contexts/FoldersContext';
import { fillNewNote } from '../../hooks/useStartNote';
import { ActionMenuItem } from '../ActionMenu';
import { ClashView } from '../Phone/ClashView';
import { isClash } from '../Phone/uploads';
import type { ReminderDraft } from '../Reminders/reminderForm';
import { SaveAsTemplate } from '../Templates/SaveAsTemplate';
import { AddTemplate, StartStrip } from '../Templates/StartSheet';
import { NoteEditor } from './NoteEditor';
import { NoteEditorHost } from './NoteEditorHost';
import { NoteMentions } from './NoteMentions';
import { NoteReminders } from './NoteReminders';

interface PersonalEditorProps {
  note: Note;
  /** No cambia mientras la nota está abierta, aunque al crearse cambie su id. */
  editorKey: string;
  drafts: NoteDrafts<Note>;
  closing: CloseNote;
  onClose: () => void;
  /** Al lado de la lista, o en una ventana. */
  variant: 'window' | 'panel';
  folders: string[];
  folderMenu: ActionMenuItem[];
  onAddImage: (note: Note, file: File) => Promise<void>;
  onDeleteImage: (noteId: string, attachmentId: string) => Promise<void>;
  onTogglePin: (id: string) => void;
  onShare: (id: string) => void;
  onSelect: (id: string) => void;
  /** Todas las notas propias: de ellas salen las que citan a esta. */
  notes: Note[];
  onFollow: (id: string) => void;
  reminders: NoteRemindersData;
  onOpenReminder: (id: string) => void;
  /** Uno nuevo en el editor. Sin borrador, lleva el nombre de la nota. */
  onRemind: (title: string, draft?: ReminderDraft) => void;
  onExport: (format: string, id: string) => void;
  onDelete: (id: string) => void;
  /** Al recuperar una versión del historial. */
  onRestored: (note: Note) => void;
}

/** Una nota propia, abierta. */
const PersonalEditor: React.FC<PersonalEditorProps> = ({
  note,
  editorKey,
  drafts,
  closing,
  onClose,
  variant,
  folders,
  folderMenu,
  onAddImage,
  onDeleteImage,
  onTogglePin,
  onShare,
  onSelect,
  notes,
  onFollow,
  reminders,
  onOpenReminder,
  onRemind,
  onExport,
  onDelete,
  onRestored,
}) => {
  const [uploading, setUploading] = React.useState(false);
  const [sheet, setSheet] = React.useState<'add' | 'save'>();
  const { groups } = useFolders();
  const { id } = note;
  const saved = !isNewNoteId(id);
  const entry = usePhone().store?.entry(id);
  const other = isClash(entry) ? entry?.other : undefined;
  // En el teléfono se guardan las imágenes de las notas que se abren.
  React.useEffect(() => {
    if (saved) phone.opened(id);
  }, [id, saved]);
  const text = {
    title: drafts.valueOf(note, 'title') ?? '',
    content: drafts.valueOf(note, 'content') ?? '',
  };
  const name = noteTitle(text);
  const templateMenu: ActionMenuItem[] = [
    {
      label: 'Añadir una plantilla',
      detail: 'Al final de esta nota',
      onSelect: () => setSheet('add'),
    },
    {
      label: 'Guardar como plantilla',
      detail: 'Para empezar otras iguales',
      onSelect: () => setSheet('save'),
    },
  ];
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
      variant={variant}
      noteId={id}
      label={saved ? `Nota: ${name}` : 'Nueva nota'}
      onClose={onClose}
    >
      {entry && other ? (
        <ClashView key={editorKey} entry={entry} other={other} onClose={onClose} />
      ) : (
        <NoteEditor
          key={editorKey}
          note={note}
          drafts={drafts}
          closing={closing}
          onClose={onClose}
          caption={folders.join(', ')}
          images={note.attachments}
          onAddImage={file => void addImage(file)}
          onDeleteImage={image => void onDeleteImage(id, image)}
          uploading={uploading}
          onOpenLink={onFollow}
          canLink
          below={
            saved && (
              <>
                <NoteMentions noteId={id} notes={notes} onOpen={onFollow} />
                <NoteReminders
                  noteId={id}
                  data={reminders}
                  onOpen={onOpenReminder}
                  onNew={draft => onRemind(name, draft)}
                />
              </>
            )
          }
          pinned={note.is_pinned}
          onTogglePin={saved ? () => onTogglePin(id) : undefined}
          onShare={saved ? () => onShare(id) : undefined}
          history={saved ? { path: `notes/${id}`, onNote: onRestored } : undefined}
          folderMenu={saved ? folderMenu : undefined}
          menu={
            // Sin escribir nada, las plantillas están al pie. Una nueva se guarda sola, quizá con
            // el menú abierto: las entradas que la necesitan guardada ya ocupan su sitio, para que
            // ninguna cambie bajo el dedo.
            saved || text.title || text.content
              ? [
                  { label: 'Seleccionar varias', disabled: !saved, onSelect: () => onSelect(id) },
                  { label: 'Poner recordatorio', disabled: !saved, onSelect: () => onRemind(name) },
                  ...templateMenu,
                  {
                    label: 'Imprimir / PDF',
                    disabled: !saved,
                    onSelect: () => onExport('pdf', id),
                  },
                  {
                    label: 'Descargar TXT',
                    disabled: !saved,
                    onSelect: () => onExport('txt', id),
                  },
                  {
                    label: 'Mover a la papelera',
                    danger: true,
                    disabled: !saved,
                    onSelect: () => onDelete(id),
                  },
                ]
              : []
          }
          start={
            <StartStrip
              onStart={(template, answers) => {
                fillNewNote(id, template, answers, groups);
                drafts.commit(note);
              }}
            />
          }
        />
      )}
      {sheet === 'add' && !other && (
        <AddTemplate
          title="Añadir a esta nota"
          content={text.content}
          onAdd={content => {
            drafts.setField(note, 'content', content);
            drafts.commit(note);
          }}
          onClose={() => setSheet(undefined)}
        />
      )}
      {sheet === 'save' && <SaveAsTemplate note={text} onClose={() => setSheet(undefined)} />}
    </NoteEditorHost>
  );
};

export default PersonalEditor;
