import { useState } from 'react';
import { FaStickyNote, FaTimes } from 'react-icons/fa';
import { Link } from 'react-router-dom';
import { useNoteLinks } from '../../hooks/useNoteLinks';
import { noteTitle } from '../../utils/noteTitle';
import { NoteSearch } from '../Notes/NoteSearch';
import type { ReminderFields } from './reminderForm';

/** La nota de la que sale el recordatorio. */
export function NotePicker({
  note,
  openable,
  onChange,
}: {
  note: ReminderFields['note'];
  /** Con cambios sin guardar no se ofrece irse a la nota. */
  openable: boolean;
  onChange: (note: ReminderFields['note']) => void;
}) {
  useNoteLinks();
  const [searching, setSearching] = useState(false);
  if (searching)
    return (
      <NoteSearch
        onCancel={() => setSearching(false)}
        onPick={picked => {
          setSearching(false);
          const { id, title, content } = picked;
          onChange({ id, title, content, isDeleted: false });
        }}
      />
    );
  if (!note)
    return (
      <button type="button" className="pill" onClick={() => setSearching(true)}>
        <FaStickyNote aria-hidden /> Enlazar una nota
      </button>
    );
  const name = noteTitle(note);
  return (
    <div className="linked-note">
      <FaStickyNote aria-hidden />
      {openable && !note.isDeleted ? (
        <Link to={`/notes?note=${note.id}`}>{name}</Link>
      ) : (
        <span>
          {name}
          {note.isDeleted && <small> (está en la papelera)</small>}
        </span>
      )}
      <button
        type="button"
        className="round-button"
        aria-label={`Quitar la nota ${name}`}
        onClick={() => onChange(null)}
      >
        <FaTimes aria-hidden />
      </button>
    </div>
  );
}
