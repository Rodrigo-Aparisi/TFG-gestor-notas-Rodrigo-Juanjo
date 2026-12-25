import { useEffect, useRef, useState } from 'react';
import { useNow } from '../../hooks/useNow';
import type { GroupMember } from '../../types';
import Dialog from '../Dialog';
import { readDay } from '../Reminders/readDate';
import { addDays, dayOf, longDay } from '../Reminders/reminderDates';
import '../../styles/noteSearch.css';

interface AssignTaskProps {
  members: Pick<GroupMember, 'user_id' | 'username'>[];
  /** Quién la tiene ahora. */
  now: { id: string; due: string | null } | null;
  returnFocus: () => HTMLElement | null;
  onClose: () => void;
  onPick: (id: string | null, due: string | null) => void;
}

/** Quién hace la tarea y, después, para qué día. */
export function AssignTask({ members, now, returnFocus, onClose, onPick }: AssignTaskProps) {
  const [who, setWho] = useState<string | null>(null);
  return (
    <Dialog
      title={who ? '¿Para qué día?' : '¿Quién lo hace?'}
      onClose={onClose}
      returnFocus={returnFocus}
      preferReturn
    >
      <div className="note-search">
        {who ? (
          <PickDay due={now?.due ?? null} onPick={due => onPick(who, due)} />
        ) : (
          <ul>
            {members.map(({ user_id, username }, i) => (
              <li key={user_id}>
                <button
                  type="button"
                  data-autofocus={i === 0 || undefined}
                  onClick={() => setWho(user_id)}
                >
                  {username}
                </button>
              </li>
            ))}
            {now && (
              <li>
                <button type="button" onClick={() => onPick(null, null)}>
                  Nadie
                </button>
              </li>
            )}
          </ul>
        )}
      </div>
    </Dialog>
  );
}

function PickDay({ due, onPick }: { due: string | null; onPick: (due: string | null) => void }) {
  const [text, setText] = useState('');
  const first = useRef<HTMLButtonElement>(null);
  const now = useNow();
  const today = dayOf(now);
  const tomorrow = addDays(today, 1);
  const written = readDay(text, now);
  // El botón que se ha pulsado ya no está: sin esto, el foco se queda fuera de la ventana.
  useEffect(() => first.current?.focus(), []);

  return (
    <>
      <ul>
        <li>
          <button type="button" ref={first} onClick={() => onPick(null)}>
            Sin fecha
          </button>
        </li>
        {due && due !== today && due !== tomorrow && (
          <li>
            <button type="button" onClick={() => onPick(due)}>
              {longDay(due)}
            </button>
          </li>
        )}
        <li>
          <button type="button" onClick={() => onPick(today)}>
            Hoy
          </button>
        </li>
        <li>
          <button type="button" onClick={() => onPick(tomorrow)}>
            Mañana
          </button>
        </li>
      </ul>
      <form
        className="note-search-bar"
        onSubmit={event => {
          event.preventDefault();
          if (written) onPick(written);
        }}
      >
        <input
          aria-label="Otro día"
          placeholder="Otro día: 3 de enero, el lunes..."
          value={text}
          onChange={event => setText(event.target.value)}
        />
        {written && <button type="submit">Poner: {longDay(written)}</button>}
      </form>
    </>
  );
}
