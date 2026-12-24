import { KeyboardEvent, useEffect, useMemo, useRef, useState } from 'react';
import { FaChevronLeft, FaChevronRight } from 'react-icons/fa';
import {
  addDays,
  longDay,
  monthName,
  monthStart,
  LETTERS,
  WEEKDAYS,
  weekStart,
} from './reminderDates';

interface MonthProps {
  selected: string | null;
  today: string;
  /** El primer día que se puede elegir. */
  min?: string;
  /** Los días con algo, entre dos fechas. */
  marked?: (from: string, to: string) => ReadonlySet<string>;
  /** Qué se dice de los días marcados. */
  markedAs?: string;
  onSelect: (day: string) => void;
  /** Al abrirse en una ventana propia, se empieza en el día elegido. */
  startOnDay?: boolean;
}

const monthEnd = (day: string) => addDays(monthStart(day, 1), -1);
/** El mismo día de otro mes, o el último si no lo tiene. */
const inMonth = (day: string, months: number) => {
  const first = monthStart(day, months);
  const same = first.slice(0, 8) + day.slice(8);
  return same > monthEnd(first) ? monthEnd(first) : same;
};
const moveBy = (event: KeyboardEvent, day: string): string | null => {
  switch (event.key) {
    case 'ArrowLeft':
      return addDays(day, -1);
    case 'ArrowRight':
      return addDays(day, 1);
    case 'ArrowUp':
      return addDays(day, -7);
    case 'ArrowDown':
      return addDays(day, 7);
    case 'Home':
      return weekStart(day);
    case 'End':
      return addDays(weekStart(day), 6);
    case 'PageUp':
      return inMonth(day, event.shiftKey ? -12 : -1);
    case 'PageDown':
      return inMonth(day, event.shiftKey ? 12 : 1);
    default:
      return null;
  }
};

/** Un mes para elegir día, con el ratón o con las flechas. */
export function Month({
  selected,
  today,
  min,
  marked,
  markedAs = 'con recordatorios',
  onSelect,
  startOnDay,
}: MonthProps) {
  const from = (day: string) => (min && day < min ? min : day);
  const [active, setActive] = useState(() => from(selected ?? today));
  const [seen, setSeen] = useState(selected);
  if (seen !== selected) {
    setSeen(selected);
    if (selected) setActive(from(selected));
  }
  const grid = useRef<HTMLDivElement>(null);
  const moving = useRef(false);
  useEffect(() => {
    if (!moving.current) return;
    moving.current = false;
    grid.current?.querySelector<HTMLElement>('[tabindex="0"]')?.focus();
  }, [active]);

  const first = monthStart(active);
  const last = monthEnd(active);
  const marks = useMemo(() => marked?.(first, last), [marked, first, last]);
  const weeks: string[][] = [];
  for (let start = weekStart(first); start <= last; start = addDays(start, 7))
    weeks.push(LETTERS.map((_, index) => addDays(start, index)));

  return (
    <div className="month">
      <div className="month-head">
        <span className="month-name" aria-live="polite">
          {monthName(first)}
        </span>
        <button
          type="button"
          className="round-button"
          aria-label="Mes anterior"
          disabled={!!min && first <= min}
          onClick={() => setActive(from(inMonth(active, -1)))}
        >
          <FaChevronLeft aria-hidden />
        </button>
        <button
          type="button"
          className="round-button"
          aria-label="Mes siguiente"
          onClick={() => setActive(from(inMonth(active, 1)))}
        >
          <FaChevronRight aria-hidden />
        </button>
      </div>
      <div
        ref={grid}
        role="grid"
        aria-label={monthName(first)}
        onKeyDown={event => {
          const next = moveBy(event, active);
          if (!next) return;
          event.preventDefault();
          moving.current = true;
          setActive(from(next));
        }}
      >
        <div role="row" className="month-week">
          {LETTERS.map((letter, index) => (
            <span key={letter} role="columnheader" aria-label={WEEKDAYS[index]}>
              {letter}
            </span>
          ))}
        </div>
        {weeks.map(week => (
          <div key={week[0]} role="row" className="month-week">
            {week.map(day =>
              day < first || day > last ? (
                <span key={day} role="gridcell" />
              ) : (
                <span key={day} role="gridcell" aria-selected={day === selected}>
                  <button
                    type="button"
                    className="month-day"
                    data-marked={marks?.has(day) || undefined}
                    aria-label={`${longDay(day)}${marks?.has(day) ? `, ${markedAs}` : ''}`}
                    aria-current={day === today ? 'date' : undefined}
                    disabled={!!min && day < min}
                    tabIndex={day === active ? 0 : -1}
                    data-autofocus={(startOnDay && day === active) || undefined}
                    onClick={() => {
                      setActive(day);
                      onSelect(day);
                    }}
                  >
                    {Number(day.slice(8))}
                  </button>
                </span>
              )
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
