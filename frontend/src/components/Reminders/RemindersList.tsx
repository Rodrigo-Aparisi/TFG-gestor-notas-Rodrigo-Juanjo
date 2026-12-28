import { useId, useMemo, useState } from 'react';
import { FaChevronDown, FaChevronUp, FaRegBell, FaTimes } from 'react-icons/fa';
import type { RemindersData } from '../../hooks/useReminders';
import type { Reminder } from '../../types';
import { groupDays, groupDetail } from './CatchUp';
import { LateGroup, lateGroups } from './late';
import { byDate, dayOf, dueOf, inSections, isPending, longDay, nextTimes } from './reminderDates';
import { NextTimeRow, ReminderRow, RowActions } from './ReminderRow';

const latestFirst = (a: Reminder, b: Reminder) =>
  +b.updatedAt - +a.updatedAt || b.id.localeCompare(a.id);

function Section({
  title,
  reminders,
  dated,
  empty,
  actions,
}: {
  title: string;
  reminders: Reminder[];
  dated: boolean;
  /** Lo que se dice sin ninguno. Sin texto, la sección no sale. */
  empty?: string;
  actions: RowActions;
}) {
  if (!reminders.length && !empty) return null;
  return (
    <section className="reminder-section" aria-label={title}>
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

/** Las veces atrasadas de una serie en una sola fila, que se abre para verlas una a una. */
function LateGroupRow({ group, actions }: { group: LateGroup; actions: RowActions }) {
  const [expanded, setExpanded] = useState(false);
  const listId = useId();
  const today = dayOf(actions.now);
  const { reminders } = group;
  return (
    <li className="late-group">
      <button
        type="button"
        className="reminder-open"
        aria-expanded={expanded}
        aria-controls={listId}
        onClick={() => setExpanded(!expanded)}
      >
        {expanded ? <FaChevronUp aria-hidden /> : <FaChevronDown aria-hidden />}
        <span className="reminder-text">
          <span className="reminder-title">{reminders[reminders.length - 1].title}</span>
          <span className="reminder-detail">{groupDetail(group, today)}</span>
        </span>
        <span className="reminder-when late">{groupDays(group, today)}</span>
      </button>
      <ul id={listId} hidden={!expanded}>
        {expanded &&
          reminders.map(reminder => (
            <ReminderRow key={reminder.id} reminder={reminder} dated {...actions} />
          ))}
      </ul>
    </li>
  );
}

/** Lo atrasado, con el botón que lo resuelve de una vez. */
function LateSection({
  reminders,
  groups,
  onCatchUp,
  actions,
}: {
  reminders: Reminder[];
  groups: LateGroup[];
  onCatchUp: () => void;
  actions: RowActions;
}) {
  if (!reminders.length) return null;
  return (
    <section className="reminder-section late" aria-label="Atrasados">
      <div className="late-head">
        <h2>
          Atrasados <span>{reminders.length}</span>
        </h2>
        <button type="button" className="btn-primary" onClick={onCatchUp}>
          Ponerse al día
        </button>
      </div>
      <ul>
        {groups.map(group =>
          group.reminders.length > 1 ? (
            <LateGroupRow key={group.key} group={group} actions={actions} />
          ) : (
            <ReminderRow key={group.key} reminder={group.reminders[0]} dated {...actions} />
          )
        )}
      </ul>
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
    .filter(reminder => dayOf(dueOf(reminder).dateTime) === day)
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
  canAdd,
  day,
  onClearDay,
  onCatchUp,
  actions,
}: {
  data: RemindersData;
  /** Los que cumplen la búsqueda. */
  reminders: Reminder[];
  searching: boolean;
  /** Si arriba está la línea para escribir uno (sin conexión no sale). */
  canAdd: boolean;
  /** Solo los de este día. */
  day: string | null;
  onClearDay: () => void;
  onCatchUp: () => void;
  actions: RowActions;
}) {
  const { now } = actions;
  const sections = useMemo(() => inSections(reminders, now), [reminders, now]);
  const late = useMemo(
    () => lateGroups(sections.late, data.reminders),
    [sections.late, data.reminders]
  );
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
        <div role="status" className="empty-reminders">
          <FaRegBell aria-hidden />
          <p>No hay recordatorios para mostrar</p>
          {canAdd && <p className="quiet-text">Escribe arriba lo primero que quieras recordar.</p>}
        </div>
      ) : (
        <>
          <LateSection
            reminders={sections.late}
            groups={late}
            onCatchUp={onCatchUp}
            actions={actions}
          />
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
