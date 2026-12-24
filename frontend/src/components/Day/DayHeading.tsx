import { useCallback, useState } from 'react';
import { FaChevronLeft, FaChevronRight } from 'react-icons/fa';
import { Link, useNavigate } from 'react-router-dom';
import type { Note } from '../../types';
import { dayLabel } from '../../utils/diary';
import Dialog from '../Dialog';
import { Month } from '../Reminders/Month';
import { addDays, longDay } from '../Reminders/reminderDates';

/** La página de un día. Hoy es siempre `/day`, para que un marcador no se quede en una fecha. */
export const dayPath = (day: string, today: string) => (day === today ? '/day' : `/day/${day}`);

/** El título de la nota del día: la fecha, los días de al lado y el calendario. */
export function DayHeading({ day, today, notes }: { day: string; today: string; notes: Note[] }) {
  const navigate = useNavigate();
  const [calendar, setCalendar] = useState(false);
  const label = dayLabel(day, today);
  const written = useCallback(
    (from: string, to: string) =>
      new Set(
        notes.flatMap(({ diary_day }) =>
          diary_day && diary_day >= from && diary_day <= to ? [diary_day] : []
        )
      ),
    [notes]
  );
  const go = (to: string) => {
    setCalendar(false);
    if (to !== day) navigate(dayPath(to, today));
  };

  return (
    <div className="day-heading">
      <Link
        to={dayPath(addDays(day, -1), today)}
        className="note-tool"
        aria-label="Día anterior"
        title="Día anterior"
      >
        <FaChevronLeft aria-hidden />
      </Link>
      <h1>
        <button type="button" aria-haspopup="dialog" onClick={() => setCalendar(true)}>
          <span>{longDay(day)}</span>
          <small>{label && `${label} · `}Ver calendario</small>
        </button>
      </h1>
      <Link
        to={dayPath(addDays(day, 1), today)}
        className="note-tool"
        aria-label="Día siguiente"
        title="Día siguiente"
      >
        <FaChevronRight aria-hidden />
      </Link>
      {calendar && (
        <Dialog sheet title="Calendario" onClose={() => setCalendar(false)}>
          <Month
            selected={day}
            today={today}
            marked={written}
            markedAs="escrito"
            onSelect={go}
            startOnDay
          />
          <button type="button" className="day-to-today" onClick={() => go(today)}>
            Ir a hoy
          </button>
        </Dialog>
      )}
    </div>
  );
}
