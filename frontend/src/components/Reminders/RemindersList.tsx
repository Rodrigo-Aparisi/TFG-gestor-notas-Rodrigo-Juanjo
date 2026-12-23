import { useMemo } from 'react';
import { FaTimes } from 'react-icons/fa';
import type { RemindersData } from '../../hooks/useReminders';
import type { Reminder } from '../../types';
import { byDate, dayOf, inSections, isPending, longDay, nextTimes } from './reminderDates';
import { NextTimeRow, ReminderRow, RowActions } from './ReminderRow';

const latestFirst = (a: Reminder, b: Reminder) =>
  +b.updatedAt - +a.updatedAt || b.id.localeCompare(a.id);

function Section({
  title,
  reminders,
  dated,
  late,
  empty,
  actions,
}: {
  title: string;
  reminders: Reminder[];
  dated: boolean;
  late?: boolean;
  /** Lo que se dice sin ninguno. Sin texto, la sección no sale. */
  empty?: string;
  actions: RowActions;
}) {
  if (!reminders.length && !empty) return null;
  return (
    <section className={`reminder-section ${late ? 'late' : ''}`} aria-label={title}>
      <h2>
        {title} {reminders.length > 0 && <span>{reminders.length}</span>}
      </h2>
      {reminders.length > 0 ? (
        <ul>
          {reminders.map(reminder => (
            <ReminderRow key={reminder.id} reminder={reminder} dated={dated} {...actions} />
          ))}
        </ul>
      ) : (
        <p className="quiet-text">{empty}</p>
      )}
    </section>
  );
}

/** Los de un día: pendientes, completados y las próximas veces de los que se repiten. */
export function DayReminders({
  day,
  reminders,
  actions,
}: {
  day: string;
  reminders: Reminder[];
  actions: RowActions;
}) {
  const here = reminders
    .filter(reminder => dayOf(reminder.dateTime) === day)
    .sort((a, b) => Number(isPending(b)) - Number(isPending(a)) || byDate(a, b));
  const next = reminders.filter(
    reminder => isPending(reminder) && nextTimes(reminder, day, day).length > 0
  );
  if (!here.length && !next.length) return <p className="quiet-text">Nada para este día.</p>;
  return (
    <ul>
      {here.map(reminder => (
        <ReminderRow key={reminder.id} reminder={reminder} dated={false} {...actions} />
      ))}
      {next.sort(byDate).map(reminder => (
        <NextTimeRow key={reminder.id} reminder={reminder} onOpen={actions.onOpen} />
      ))}
    </ul>
  );
}

/** Lo pendiente por cuándo toca, y los completados al pedirlos. */
export function RemindersList({
  data,
  reminders,
  searching,
  day,
  onClearDay,
  actions,
}: {
  data: RemindersData;
  /** Los que cumplen la búsqueda. */
  reminders: Reminder[];
  searching: boolean;
  /** Solo los de este día. */
  day: string | null;
  onClearDay: () => void;
  actions: RowActions;
}) {
  const { now } = actions;
  const sections = useMemo(() => inSections(reminders, now), [reminders, now]);
  const done = useMemo(
    () => reminders.filter(reminder => !isPending(reminder)).sort(latestFirst),
    [reminders]
  );

  if (day && !searching)
    return (
      <section className="reminder-section" aria-label={longDay(day)}>
        <div className="day-filter">
          <h2>{longDay(day)}</h2>
          <button
            type="button"
            className="round-button"
            aria-label="Quitar el día"
            onClick={onClearDay}
          >
            <FaTimes aria-hidden />
          </button>
        </div>
        <DayReminders day={day} reminders={reminders} actions={actions} />
      </section>
    );

  const anyPending = reminders.some(isPending);
  const showDone = searching || data.done.open;
  return (
    <>
      {data.more && (
        <p className="quiet-text">
          Tienes más de 1000 pendientes: aquí están los 1000 primeros. Los demás salen al buscarlos.
        </p>
      )}
      {searching && !reminders.length ? (
        <p role="status" className="empty-reminders">
          {data.loading ? 'Buscando...' : 'Ningún recordatorio con ese texto.'}
        </p>
      ) : !anyPending && !searching ? (
        <p role="status" className="empty-reminders">
          No hay recordatorios para mostrar
        </p>
      ) : (
        <>
          <Section title="Atrasados" reminders={sections.late} dated late actions={actions} />
          <Section
            title="Hoy"
            reminders={sections.today}
            dated={false}
            empty={searching ? undefined : 'Nada más para hoy.'}
            actions={actions}
          />
          <Section title="Mañana" reminders={sections.tomorrow} dated={false} actions={actions} />
          <Section title="Esta semana" reminders={sections.week} dated actions={actions} />
          <Section title="Más adelante" reminders={sections.later} dated actions={actions} />
        </>
      )}
      {!searching && (
        <button
          type="button"
          className="show-done"
          aria-expanded={data.done.open}
          onClick={data.done.open ? data.done.hide : data.done.show}
        >
          {data.done.open ? 'Ocultar completados' : 'Ver completados'}
        </button>
      )}
      {showDone && (
        <Section
          title="Completados"
          reminders={done}
          dated
          empty={
            searching ? undefined : data.loading ? 'Cargando completados...' : 'Ninguno todavía.'
          }
          actions={actions}
        />
      )}
      {!searching && data.done.open && data.done.more && (
        <button
          type="button"
          className="show-done"
          disabled={data.loading}
          onClick={data.done.loadMore}
        >
          Ver más completados
        </button>
      )}
    </>
  );
}
