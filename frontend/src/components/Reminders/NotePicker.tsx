import { useEffect, useRef, useState } from 'react';
import { FaStickyNote, FaTimes } from 'react-icons/fa';
import { Link } from 'react-router-dom';
import { noteService } from '../../services/api';
import { isSessionClosedError } from '../../services/tokenStore';
import type { Note } from '../../types';
import { getFriendlyErrorMessage } from '../../utils/errorMessages';
import { noteSearchText, noteTitle } from '../../utils/noteTitle';
import { plain } from './plain';
import type { ReminderFields } from './reminderForm';

const SHOWN = 6;

function NoteSearch({ onPick, onCancel }: { onPick: (note: Note) => void; onCancel: () => void }) {
  const [notes, setNotes] = useState<Note[] | null>(null);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  useEffect(() => {
    let here = true;
    noteService
      .getNotes()
      .then(({ notes }: { notes: Note[] }) => {
        if (here) setNotes(notes.filter(note => !note.is_deleted));
      })
      .catch((failure: unknown) => {
        if (here && !isSessionClosedError(failure))
          setError(getFriendlyErrorMessage(failure, 'No se pudieron cargar las notas'));
      });
    return () => {
      here = false;
    };
  }, []);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => input.current?.focus(), []);
  const query = plain(search.trim());
  const found = notes?.filter(note => plain(noteSearchText(note)).includes(query));

  return (
    <div className="note-search">
      <div className="note-search-bar">
        <input
          ref={input}
          type="search"
          aria-label="Buscar la nota"
          placeholder="Buscar en tus notas"
          value={search}
          onChange={event => setSearch(event.target.value)}
          onKeyDown={event => {
            // Intro elige la primera, no guarda el recordatorio.
            if (event.key !== 'Enter') return;
            event.preventDefault();
            if (query && found?.[0]) onPick(found[0]);
          }}
        />
        <button type="button" className="round-button" aria-label="No enlazar" onClick={onCancel}>
          <FaTimes aria-hidden />
        </button>
      </div>
      {error ? (
        <p role="alert" className="field-error">
          {error}
        </p>
      ) : !found ? (
        <p role="status" className="quiet-text">
          Cargando notas...
        </p>
      ) : found.length === 0 ? (
        <p role="status" className="quiet-text">
          {query ? 'Ninguna nota con ese texto.' : 'Aún no tienes notas.'}
        </p>
      ) : (
        <ul aria-label="Notas">
          {found.slice(0, SHOWN).map(note => (
            <li key={note.id}>
              <button type="button" onClick={() => onPick(note)}>
                {noteTitle(note)}
              </button>
            </li>
          ))}
          {found.length > SHOWN && (
            <li className="quiet-text">Hay {found.length - SHOWN} más: escribe para buscarla.</li>
          )}
        </ul>
      )}
    </div>
  );
}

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
  const [searching, setSearching] = useState(false);
  if (searching)
    return (
      <NoteSearch
        onCancel={() => setSearching(false)}
        onPick={picked => {
          setSearching(false);
          onChange({ id: picked.id, title: noteTitle(picked), isDeleted: false });
        }}
      />
    );
  if (!note)
    return (
      <button type="button" className="pill" onClick={() => setSearching(true)}>
        <FaStickyNote aria-hidden /> Enlazar una nota
      </button>
    );
  const name = noteTitle({ title: note.title });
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
