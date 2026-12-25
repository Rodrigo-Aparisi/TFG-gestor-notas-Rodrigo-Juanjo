import { ReactNode, useEffect, useRef, useState } from 'react';
import { FaTimes } from 'react-icons/fa';
import { useNoteLinks } from '../../hooks/useNoteLinks';
import { noteService } from '../../services/api';
import { isSessionClosedError } from '../../services/tokenStore';
import type { Note } from '../../types';
import { getFriendlyErrorMessage } from '../../utils/errorMessages';
import { noteSearchText, noteTitle } from '../../utils/noteTitle';
import { matcher } from '../Reminders/plain';
import '../../styles/noteSearch.css';

const SHOWN = 6;

interface NoteSearchProps {
  onPick: (note: Note) => void;
  /** Dentro de una ventana no hace falta: ya tiene su botón de cerrar. */
  onCancel?: () => void;
  /** La nota desde la que se busca. */
  exclude?: string;
  /** Las notas entre las que buscar, si ya se tienen: así vale sin conexión. */
  notes?: Note[];
  /** Lo que se dice de cada una debajo de su nombre. */
  detail?: (note: Note) => ReactNode;
}

/** Buscar una nota propia para enlazarla. */
export function NoteSearch({ onPick, onCancel, exclude, notes: given, detail }: NoteSearchProps) {
  useNoteLinks();
  const [loaded, setNotes] = useState<Note[] | null>(null);
  const notes = given ?? loaded;
  const ready = !!given;
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  useEffect(() => {
    if (ready) return;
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
  }, [ready]);
  const input = useRef<HTMLInputElement>(null);
  // Con la lista ya a la vista no se abre el teclado del móvil, que la taparía.
  useEffect(() => {
    if (!ready) input.current?.focus();
  }, [ready]);
  const query = search.trim();
  const matches = matcher(query);
  const found = notes?.filter(note => note.id !== exclude && matches(noteSearchText(note)));

  return (
    <div className="note-search">
      <div className="note-search-bar">
        <input
          ref={input}
          type="search"
          data-autofocus={ready ? undefined : ''}
          aria-label="Buscar la nota"
          placeholder="Buscar en tus notas"
          value={search}
          onChange={event => setSearch(event.target.value)}
          onKeyDown={event => {
            // Intro elige la primera: no guarda el recordatorio en el que se busca.
            if (event.key !== 'Enter') return;
            event.preventDefault();
            if (query && found?.[0]) onPick(found[0]);
          }}
        />
        {onCancel && (
          <button type="button" className="round-button" aria-label="No enlazar" onClick={onCancel}>
            <FaTimes aria-hidden />
          </button>
        )}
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
          {query
            ? 'Ninguna nota con ese texto.'
            : exclude
              ? 'No tienes más notas.'
              : 'Aún no tienes notas.'}
        </p>
      ) : (
        <ul aria-label="Notas">
          {found.slice(0, SHOWN).map(note => (
            <li key={note.id}>
              <button type="button" onClick={() => onPick(note)}>
                {noteTitle(note)}
                {detail?.(note)}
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
