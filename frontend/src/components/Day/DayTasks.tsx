import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useGroupTasks } from '../../hooks/useGroupTasks';
import { plain } from '../../utils/noteMarkdown';
import { Tick } from '../Reminders/ReminderRow';
import { dayName } from '../Reminders/reminderDates';

/** Lo que te han asignado en tus grupos: lo de hoy, lo pasado y lo que no tiene día. */
export function DayTasks({ day }: { day: string }) {
  const { tasks, toggle } = useGroupTasks();
  const [all, setAll] = useState(false);
  if (!tasks.length) return null;
  const later = tasks.filter(({ due }) => due !== null && due > day);
  const shown = all ? tasks : tasks.filter(task => !later.includes(task));
  return (
    <section className="day-tasks" aria-labelledby="day-tasks">
      <h2 id="day-tasks" className="day-label">
        Te toca
      </h2>
      {shown.length > 0 && (
        <ul className="day-reminders" aria-labelledby="day-tasks">
          {shown.map(({ key, done, text, due, title, group, groupNoteId }) => {
            const name = plain(text);
            return (
              <li key={key} className={done ? 'is-done' : undefined}>
                <Tick name={name} done={done} onToggle={() => toggle(key)} />
                <Link to={`/groups?group=${group.id}&note=${groupNoteId}`}>
                  {name}
                  <small>
                    {title?.trim() ? `${title.trim()}, grupo ${group.name}` : `Grupo ${group.name}`}
                  </small>
                </Link>
                {due && <span className="day-time">{dayName(due, day)}</span>}
              </li>
            );
          })}
        </ul>
      )}
      {later.length > 0 && (
        <button
          type="button"
          className="day-later"
          aria-expanded={all}
          onClick={() => setAll(!all)}
        >
          {later.length} más adelante
        </button>
      )}
    </section>
  );
}
