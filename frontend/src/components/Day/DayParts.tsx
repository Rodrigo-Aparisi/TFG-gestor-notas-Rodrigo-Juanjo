import { useEffect, useRef, type FormEvent } from 'react';
import toast from 'react-hot-toast';
import { FaArrowRight, FaBell } from 'react-icons/fa';
import { Link } from 'react-router-dom';
import { useDayReminders } from '../../hooks/useDayReminders';
import { undoToast } from '../../services/undoToast';
import type { Group, Note } from '../../types';
import {
  bring,
  createdOn,
  dayExcerpt,
  jot,
  leftOver,
  noteOfDay,
  yearBefore,
} from '../../utils/diary';
import { noteTitle } from '../../utils/noteTitle';
import { clock, plainDay } from '../../utils/templates';
import type { PageText } from '../Notes/NoteEditor';
import { addDays, dueOf, longDay } from '../Reminders/reminderDates';
import { Check } from '../Reminders/ReminderRow';
import { dayPath } from './DayHeading';

/** Los recordatorios de hoy, para verlos sin salir de la nota. */
export function DayReminders({ day }: { day: string }) {
  const { reminders, busy, toggle } = useDayReminders(day);
  if (!reminders.length) return null;
  return (
    <ul className="day-reminders" aria-label="Recordatorios de hoy">
      {reminders.map(reminder => {
        const { dateTime, hasTime } = dueOf(reminder);
        return (
          <li key={reminder.id} className={reminder.statusId === 1 ? undefined : 'is-done'}>
            <Check
              reminder={reminder}
              busy={busy.has(reminder.id)}
              onToggle={() => void toggle(reminder)}
            />
            <Link to={`/reminder/${reminder.id}`}>{reminder.title}</Link>
            {hasTime && (
              <span className="day-time">
                <FaBell aria-hidden />
                {clock(dateTime)}
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}

const fromDay = (day: string, today: string) => {
  if (day === addDays(today, -1)) return 'de ayer';
  return `del ${day > addDays(today, -7) ? longDay(day).split(' ')[0]!.toLowerCase() : plainDay(day)}`;
};

/** Lo que quedó sin marcar el último día escrito. Se copia a hoy; aquel día no cambia. */
export function LeftOver({ before, day, text }: { before: Note; day: string; text: PageText }) {
  // El aviso de deshacer dura más que este render: mira siempre lo último que hay escrito.
  const latest = useRef(text);
  latest.current = text;
  useEffect(() => () => toast.dismiss('undo-bring'), []);

  const boxes = leftOver(before.content, text.content);
  if (!boxes.length) return null;
  const one = boxes.length === 1;
  const take = () => {
    const old = text.content;
    const brought = bring(old, boxes);
    text.change(brought);
    undoToast({
      id: 'undo-bring',
      text: one ? 'Traída a hoy' : 'Traídas a hoy',
      undo: async () => {
        const { content, change } = latest.current;
        if (content === brought) return change(old);
        // Se ha escrito después: se quita solo lo traído.
        const lines = new Set(boxes.map(box => `- [ ] ${box}`));
        change(
          content
            .split('\n')
            .filter(line => !lines.has(line))
            .join('\n')
        );
      },
      failed: 'No se pudo deshacer',
    });
  };
  return (
    <button type="button" className="day-left" onClick={take}>
      <span>
        <b>
          {one ? 'Quedó 1 cosa' : `Quedaron ${boxes.length} cosas`}{' '}
          {fromDay(before.diary_day!, day)}
        </b>
        <small>{boxes.join(', ')}</small>
      </span>
      <span className="day-gold">Traer</span>
    </button>
  );
}

/** Una línea al final de los apuntes sin ir hasta allí. Hoy lleva la hora. */
export function JotBar({
  today,
  text,
  value,
  onChange,
}: {
  today: boolean;
  text: PageText;
  value: string;
  onChange: (value: string) => void;
}) {
  const add = (event: FormEvent) => {
    event.preventDefault();
    if (!value.trim()) return;
    text.change(jot(text.content, value, today ? new Date() : undefined));
    onChange('');
  };
  return (
    <form className="day-jot" onSubmit={add}>
      <input
        value={value}
        onChange={event => onChange(event.target.value)}
        aria-label="Apuntar algo"
        placeholder={today ? 'Apuntar algo...' : 'Añadir a este día...'}
        autoComplete="off"
        enterKeyHint="done"
      />
      <button type="submit" className="btn-primary" aria-label="Apuntar" title="Apuntar">
        <FaArrowRight aria-hidden />
      </button>
    </form>
  );
}

/** Lo que va tras el texto: las notas de ese día y el mismo día del año pasado. */
export function DayAround({
  day,
  today,
  notes,
  groups,
  onOpen,
}: {
  day: string;
  today: string;
  notes: Note[];
  groups: Group[];
  onOpen: (id: string) => void;
}) {
  const made = createdOn(notes, day);
  const yearAgo = yearBefore(day);
  const old = yearAgo ? noteOfDay(notes, yearAgo) : undefined;
  const said = old && dayExcerpt(old.content);
  return (
    <>
      {made.length > 0 && (
        <section className="day-notes" aria-labelledby="day-notes">
          <h2 id="day-notes" className="day-label">
            {day === today ? 'Notas de hoy' : 'Notas de este día'}
          </h2>
          <ul>
            {made.map(note => (
              <li key={note.id}>
                <button type="button" onClick={() => onOpen(note.id)}>
                  <span
                    className="nav-dot"
                    style={{
                      backgroundColor: groups.find(({ noteIds }) => noteIds.includes(note.id))
                        ?.color,
                    }}
                    aria-hidden
                  />
                  <span className="day-note-name">{noteTitle(note)}</span>
                  <span className="day-time">{clock(new Date(note.created_at))}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {yearAgo && said && (
        <Link to={dayPath(yearAgo, today)} className="day-old">
          <small>Hace un año</small>
          <b>{said}</b>
        </Link>
      )}
      {day !== today && (
        <Link to="/day" className="day-to-today">
          Volver a hoy
        </Link>
      )}
    </>
  );
}
