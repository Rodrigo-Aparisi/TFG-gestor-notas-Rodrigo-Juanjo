import { ReactNode, useMemo, useState } from 'react';
import { FaBell, FaCompressAlt, FaFolder, FaTrash } from 'react-icons/fa';
import { useNotesContext } from '../../contexts/NotesContext';
import type { InboxActions as Actions } from '../../hooks/useInbox';
import { useOffline } from '../../hooks/usePhone';
import type { Note } from '../../types';
import { topics } from '../../utils/joinNotes';
import { noteExcerpt, noteSearchText, noteTitle } from '../../utils/noteTitle';
import Dialog from '../Dialog';
import { ownFolders } from '../Notes/FolderMenu';
import { NoteSearch } from '../Notes/NoteSearch';
import { PrivateImage } from '../PrivateImage';
import { plain } from '../Reminders/plain';
import { addDays, atTime, dayOf, weekStart } from '../Reminders/reminderDates';
import '../../styles/inbox.css';

type Sheet = 'folder' | 'remind' | 'join';

/** La captura que se está ordenando, arriba de cada hoja. */
export function Preview({ note }: { note: Pick<Note, 'title' | 'content' | 'images'> }) {
  const excerpt = noteExcerpt(note);
  return (
    <div className="inbox-preview">
      {note.images?.[0] && <PrivateImage src={note.images[0]} alt="" />}
      <div>
        <strong>{noteTitle(note)}</strong>
        {excerpt && <p>{excerpt}</p>}
      </div>
    </div>
  );
}

/** Las horas que se proponen, sin las que ya han pasado. */
export function moments(now: Date): { label: string; date: Date }[] {
  const today = dayOf(now);
  const monday = addDays(weekStart(today), 7);
  const evening = atTime(today, '17:00') > now ? '17:00' : '21:00';
  return [
    { label: `Hoy, ${evening}`, date: atTime(today, evening) },
    { label: 'Mañana, 10:00', date: atTime(addDays(today, 1), '10:00') },
    { label: `Lunes ${Number(monday.slice(8))}, 9:00`, date: atTime(monday, '09:00') },
  ].filter(({ date }) => date > now);
}

function RemindSheet({ onPick }: { onPick: (date: Date) => void }) {
  const [now] = useState(() => new Date());
  const [other, setOther] = useState('');
  const [error, setError] = useState('');
  return (
    <>
      <ul className="inbox-choices">
        {moments(now).map(({ label, date }) => (
          <li key={label}>
            <button type="button" onClick={() => onPick(date)}>
              <FaBell aria-hidden />
              {label}
            </button>
          </li>
        ))}
      </ul>
      <form
        className="inbox-other"
        onSubmit={event => {
          event.preventDefault();
          const [day, time] = other.split('T');
          if (!day || !time) return setError('Elige el día y la hora');
          const date = atTime(day, time.slice(0, 5));
          if (date <= new Date()) return setError('Ese momento ya ha pasado');
          onPick(date);
        }}
      >
        <label htmlFor="inbox-moment">Otro momento</label>
        <div>
          <input
            id="inbox-moment"
            type="datetime-local"
            value={other}
            aria-describedby={error ? 'inbox-moment-error' : undefined}
            onChange={event => {
              setOther(event.target.value);
              setError('');
            }}
          />
          <button type="submit">Poner</button>
        </div>
        {error && (
          <p id="inbox-moment-error" role="alert" className="field-error">
            {error}
          </p>
        )}
      </form>
      <p className="quiet-text">Sigue en la bandeja hasta que lo ordenes.</p>
    </>
  );
}

const words = (note: Note) => topics(plain(noteSearchText(note)));

export function JoinSheet({
  note,
  notes,
  folderOf,
  onPick,
}: {
  note: Note;
  notes: Note[];
  folderOf: (id: string) => string;
  onPick: (id: string) => void;
}) {
  // Arriba, las que hablan de lo mismo. La cuenta es larga: solo al abrir la hoja.
  const [{ sorted, shared }] = useState(() => {
    const mine = words(note);
    // Se comparan sin acentos, pero se enseñan como están escritas.
    const written = new Map(
      (
        noteSearchText(note)
          .toLowerCase()
          .match(/[\p{L}\p{N}]{4,}/gu) ?? []
      ).map(word => [plain(word), word])
    );
    const shared = new Map<string, string[]>();
    const others = notes.filter(other => !other.inbox && other.id !== note.id);
    for (const other of others) {
      const theirs = new Set(words(other));
      const both = mine.filter(word => theirs.has(word)).map(word => written.get(word) ?? word);
      if (both.length) shared.set(other.id, both);
    }
    const score = ({ id }: Note) => shared.get(id)?.length ?? 0;
    return { sorted: others.sort((a, b) => score(b) - score(a)), shared };
  });
  return (
    <>
      <NoteSearch
        notes={sorted}
        onPick={target => onPick(target.id)}
        detail={({ id }) => {
          const both = shared.get(id);
          return both ? (
            <small className="inbox-shared">
              <FaCompressAlt aria-hidden />
              También habla de: {both.slice(0, 3).join(', ')}
            </small>
          ) : (
            <small>{folderOf(id)}</small>
          );
        }}
      />
      <p className="quiet-text">Se añade al final. En una lista entra como una casilla más.</p>
    </>
  );
}

/** Las cuatro cosas que se pueden hacer con algo de la bandeja. */
export function InboxActions({ note, actions }: { note: Note; actions: Actions }) {
  const { groups, notes = [] } = useNotesContext();
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [busy, setBusy] = useState(false);
  const offline = useOffline();
  const own = useMemo(() => ownFolders(groups), [groups]);
  const name = noteTitle(note);

  const run = async (work: () => Promise<unknown>) => {
    setSheet(null);
    setBusy(true);
    try {
      await work();
    } finally {
      setBusy(false);
    }
  };
  const button = (label: string, icon: ReactNode, onClick: () => void, off = false) => (
    <button
      type="button"
      disabled={busy || off}
      aria-label={`${label}: ${name}`}
      title={off ? 'Necesita conexión' : undefined}
      onClick={onClick}
    >
      {icon}
      <span>{label}</span>
    </button>
  );

  return (
    <div className="inbox-actions">
      {button('Carpeta', <FaFolder aria-hidden />, () => setSheet('folder'))}
      {button('Recordar', <FaBell aria-hidden />, () => setSheet('remind'), offline)}
      {button('Juntar', <FaCompressAlt aria-hidden />, () => setSheet('join'))}
      {button('Tirar', <FaTrash aria-hidden />, () => void run(() => actions.discard(note.id)))}

      {sheet === 'folder' && (
        <Dialog sheet title="¿Dónde va?" onClose={() => setSheet(null)}>
          <Preview note={note} />
          <ul className="inbox-choices">
            {own.map(folder => (
              <li key={folder.id}>
                <button type="button" onClick={() => void run(() => actions.file(note.id, folder))}>
                  <span className="nav-dot" style={{ backgroundColor: folder.color }} />
                  {folder.name}
                </button>
              </li>
            ))}
            <li>
              <button type="button" onClick={() => void run(() => actions.file(note.id, null))}>
                <span className="nav-dot inbox-no-folder" />
                <span>
                  Sin carpeta
                  <small>Sale de la bandeja y queda en Todas</small>
                </span>
              </button>
            </li>
          </ul>
        </Dialog>
      )}
      {sheet === 'remind' && (
        <Dialog sheet title="¿Cuándo te lo recuerdo?" onClose={() => setSheet(null)}>
          <Preview note={note} />
          <RemindSheet onPick={date => void run(() => actions.remind(note.id, date))} />
        </Dialog>
      )}
      {sheet === 'join' && (
        <Dialog sheet title="¿Con qué nota?" onClose={() => setSheet(null)}>
          <Preview note={note} />
          <JoinSheet
            note={note}
            notes={notes}
            folderOf={id => own.find(group => group.noteIds.includes(id))?.name ?? 'Sin carpeta'}
            onPick={id => void run(() => actions.join(note.id, id))}
          />
        </Dialog>
      )}
    </div>
  );
}
