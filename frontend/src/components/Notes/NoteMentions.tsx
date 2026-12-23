import { useMemo } from 'react';
import type { Note } from '../../types';
import { linksIn, plainLine } from '../../utils/noteMarkdown';
import { noteTitle } from '../../utils/noteTitle';

const LINE = 200;

/** La primera línea de una nota que enlaza con otra. */
const citing = (content: string, id: string) =>
  content.includes('[[')
    ? content.split('\n').find(line => linksIn(line).some(link => link.id === id))
    : undefined;

interface NoteMentionsProps {
  noteId: string;
  notes: Note[];
  onOpen: (id: string) => void;
}

/** Las notas que enlazan con esta. */
export function NoteMentions({ noteId, notes, onOpen }: NoteMentionsProps) {
  const mentions = useMemo(
    () =>
      notes.flatMap(note => {
        const line = note.id === noteId ? undefined : citing(note.content ?? '', noteId);
        return line === undefined ? [] : [{ note, line }];
      }),
    [notes, noteId]
  );
  if (mentions.length === 0) return null;
  return (
    <section className="note-mentions" aria-label="Notas que la citan">
      <h2>
        La citan <span>{mentions.length}</span>
      </h2>
      <ul>
        {mentions.map(({ note, line }) => (
          <li key={note.id}>
            <button type="button" onClick={() => onOpen(note.id)}>
              <strong>{noteTitle(note)}</strong>
              <span>{plainLine(line).slice(0, LINE)}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
