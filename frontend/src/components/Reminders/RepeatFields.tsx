import { FaMinus, FaPlus } from 'react-icons/fa';
import type { Reminder } from '../../types';
import { DayPill } from './DayPill';
import { shortDay, WEEKDAYS } from './reminderDates';
import { ReminderFields, ruleOf, setEvery, setFrequency, toggleWeekday } from './reminderForm';
import { RepeatFrequency, upcomingDates } from './repeat';

const FREQUENCIES: [RepeatFrequency, string, string, string][] = [
  ['daily', 'Cada día', 'día', 'días'],
  ['weekly', 'Cada semana', 'semana', 'semanas'],
  ['monthly', 'Cada mes', 'mes', 'meses'],
  ['yearly', 'Cada año', 'año', 'años'],
];
const LETTERS = ['L', 'M', 'X', 'J', 'V', 'S', 'D'];
const SHOWN = 3;

/** Cada cuánto se repite y hasta cuándo. */
export function RepeatFields({
  fields,
  reminder,
  today,
  onChange,
}: {
  fields: ReminderFields;
  reminder: Reminder | null;
  today: string;
  onChange: (fields: ReminderFields) => void;
}) {
  const { repeat, day } = fields;
  const rule = ruleOf(fields, reminder);
  const kind = FREQUENCIES.find(([freq]) => freq === repeat?.freq);
  const next = rule ? upcomingDates(rule, day, SHOWN + 1) : [];
  const setUntil = (until: string | null) =>
    repeat && onChange({ ...fields, repeat: { ...repeat, until } });

  return (
    <>
      <div className="field-row">
        <label htmlFor="reminder-repeat">Repetir</label>
        <div className="field-values">
          <select
            id="reminder-repeat"
            value={repeat?.freq ?? ''}
            onChange={event =>
              onChange(setFrequency(fields, (event.target.value || null) as RepeatFrequency | null))
            }
          >
            <option value="">No se repite</option>
            {FREQUENCIES.map(([freq, label]) => (
              <option key={freq} value={freq}>
                {label}
              </option>
            ))}
          </select>
          {repeat && kind && (
            <div className="repeat-every" role="group" aria-label="Cada cuánto">
              <button
                type="button"
                className="round-button"
                aria-label={`Menos ${kind[3]}`}
                disabled={repeat.every <= 1}
                onClick={() => onChange(setEvery(fields, repeat.every - 1))}
              >
                <FaMinus aria-hidden />
              </button>
              <output>
                {repeat.every} {repeat.every === 1 ? kind[2] : kind[3]}
              </output>
              <button
                type="button"
                className="round-button"
                aria-label={`Más ${kind[3]}`}
                disabled={repeat.every >= 99}
                onClick={() => onChange(setEvery(fields, repeat.every + 1))}
              >
                <FaPlus aria-hidden />
              </button>
            </div>
          )}
          {repeat?.freq === 'weekly' && (
            <div className="repeat-days" role="group" aria-label="Días de la semana">
              {LETTERS.map((letter, index) => (
                <button
                  key={letter}
                  type="button"
                  aria-label={WEEKDAYS[index]}
                  aria-pressed={repeat.days.includes(index + 1)}
                  onClick={() => onChange(toggleWeekday(fields, index + 1))}
                >
                  {letter}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
      {repeat && (
        <div className="field-row">
          <label htmlFor="reminder-until">Termina</label>
          <div className="field-values">
            <select
              id="reminder-until"
              value={repeat.until ? 'day' : ''}
              onChange={event =>
                setUntil(event.target.value ? (next[next.length - 1] ?? day) : null)
              }
            >
              <option value="">Nunca</option>
              <option value="day">El día...</option>
            </select>
            {repeat.until && (
              <DayPill
                label="Último día"
                day={repeat.until}
                today={today}
                min={day > today ? day : today}
                onSelect={setUntil}
              >
                {shortDay(repeat.until, today)}
              </DayPill>
            )}
            <p className="quiet-text" aria-live="polite">
              {next.length
                ? `Próximas: ${next
                    .slice(0, SHOWN)
                    .map(date => shortDay(date, today))
                    .join(', ')}${next.length > SHOWN ? '...' : ''}`
                : 'No habrá más veces después de esta.'}
            </p>
          </div>
        </div>
      )}
    </>
  );
}
