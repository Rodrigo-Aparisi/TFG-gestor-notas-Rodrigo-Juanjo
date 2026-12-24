import { FaChevronLeft, FaChevronRight, FaPlus, FaRedo } from 'react-icons/fa';
import type { Reminder } from '../../types';
import {
  addDays,
  atTime,
  byDate,
  dayOf,
  dueOf,
  isLate,
  isPending,
  LETTERS,
  longDay,
  nextTimes,
  timeOf,
  WEEKDAYS,
  weekName,
  weekStart,
} from './reminderDates';
import { DayReminders } from './RemindersList';
import { Check, RowActions } from './ReminderRow';

/** De qué semana se habla, y pasar a otra. */
export function WeekNav({
  day,
  today,
  onSelect,
}: {
  day: string;
  today: string;
  onSelect: (day: string) => void;
}) {
  const start = weekStart(day);
  return (
    <div className="week-nav" role="group" aria-label="Semana">
      {start !== weekStart(today) && (
        <button type="button" className="pill" onClick={() => onSelect(today)}>
          Hoy
        </button>
      )}
      <button
        type="button"
        className="round-button"
        aria-label="Semana anterior"
        onClick={() => onSelect(addDays(day, -7))}
      >
        <FaChevronLeft aria-hidden />
      </button>
      <span aria-live="polite">{weekName(start)}</span>
      <button
        type="button"
        className="round-button"
        aria-label="Semana siguiente"
        onClick={() => onSelect(addDays(day, 7))}
      >
        <FaChevronRight aria-hidden />
      </button>
    </div>
  );
}

interface Card {
  reminder: Reminder;
  /** Una vez que aún no existe. */
  next: boolean;
}
const cardsOf = (reminders: Reminder[], day: string): Card[] =>
  [
    ...reminders
      .filter(reminder => dayOf(dueOf(reminder).dateTime) === day)
      .map(reminder => ({ reminder, next: false })),
    ...reminders
      .filter(reminder => isPending(reminder) && nextTimes(reminder, day, day).length > 0)
      .map(reminder => ({
        reminder: {
          ...reminder,
          dateTime: atTime(day, timeOf(reminder.dateTime)),
          snoozedUntil: null,
        },
        next: true,
      })),
  ].sort((a, b) => byDate(a.reminder, b.reminder));

function WeekCard({ reminder, next, actions }: Card & { actions: RowActions }) {
  const isBusy = actions.busy.has(reminder.id);
  const done = isPending(reminder) === isBusy;
  // La próxima vez de una serie sale a su hora, aunque esta se haya pospuesto.
  const due = next ? reminder : dueOf(reminder);
  const time = due.hasTime && timeOf(due.dateTime);
  const again = reminder.repeat && (
    <FaRedo role="img" aria-label={next ? 'Próxima vez' : 'Se repite'} />
  );
  const title = (
    <span className="reminder-title">
      {reminder.title}
      {!time && again}
    </span>
  );
  if (next)
    return (
      <li className="week-card next">
        <button type="button" className="reminder-open" onClick={() => actions.onOpen(reminder.id)}>
          {time && (
            <span className="reminder-when">
              {time}
              {again}
            </span>
          )}
          {title}
        </button>
      </li>
    );
  return (
    <li className={`week-card ${done ? 'done' : ''}`}>
      <Check reminder={reminder} busy={isBusy} onToggle={() => actions.onToggle(reminder)} />
      <button type="button" className="reminder-open" onClick={() => actions.onOpen(reminder.id)}>
        {time && (
          <span className={`reminder-when ${isLate(reminder, actions.now) && !done ? 'late' : ''}`}>
            {time}
            {again}
          </span>
        )}
        {title}
      </button>
    </li>
  );
}

/** La semana: siete columnas si caben; si no, una tira de días y el elegido debajo. */
export function RemindersWeek({
  reminders,
  day,
  wide,
  onSelect,
  onAdd,
  actions,
}: {
  reminders: Reminder[];
  day: string;
  wide: boolean;
  onSelect: (day: string) => void;
  onAdd: (day: string) => void;
  actions: RowActions;
}) {
  const today = dayOf(actions.now);
  const start = weekStart(day);
  const days = WEEKDAYS.map((name, index) => ({ name, date: addDays(start, index) }));
  const when = (date: string) => (date === today ? 'today' : date < today ? 'past' : '');

  if (wide)
    return (
      <div className="week-board">
        {days.map(({ name, date }) => (
          <section key={date} className={`week-day ${when(date)}`} aria-label={longDay(date)}>
            <header>
              <h2 aria-current={date === today ? 'date' : undefined}>
                {name.slice(0, 3)} <strong>{Number(date.slice(8))}</strong>
              </h2>
              {date >= today && (
                <button
                  type="button"
                  className="round-button"
                  aria-label={`Añadir el ${longDay(date).toLowerCase()}`}
                  onClick={() => onAdd(date)}
                >
                  <FaPlus aria-hidden />
                </button>
              )}
            </header>
            <ul>
              {cardsOf(reminders, date).map(({ reminder, next }) => (
                <WeekCard
                  key={`${reminder.id}${next ? '/next' : ''}`}
                  reminder={reminder}
                  next={next}
                  actions={actions}
                />
              ))}
            </ul>
          </section>
        ))}
      </div>
    );

  return (
    <>
      <div className="week-strip" role="group" aria-label="Días de la semana">
        {days.map(({ date }, index) => {
          const cards = cardsOf(reminders, date);
          const left = cards.filter(card => isPending(card.reminder)).length;
          return (
            <button
              key={date}
              type="button"
              className={when(date)}
              aria-pressed={date === day}
              aria-current={date === today ? 'date' : undefined}
              aria-label={`${longDay(date)}, ${left === 1 ? '1 pendiente' : `${left} pendientes`}`}
              onClick={() => onSelect(date)}
            >
              <span>{LETTERS[index]}</span>
              <strong>{Number(date.slice(8))}</strong>
              <i data-some={left > 0 || undefined} />
            </button>
          );
        })}
      </div>
      <section className="reminder-section" aria-label={longDay(day)}>
        <h2>{longDay(day)}</h2>
        <DayReminders day={day} reminders={reminders} actions={actions} />
        {day >= today && (
          <button type="button" className="show-done" onClick={() => onAdd(day)}>
            <FaPlus aria-hidden /> Añadir a este día
          </button>
        )}
      </section>
    </>
  );
}
