import { ReactNode, useRef, useState } from 'react';
import { FaCalendarAlt } from 'react-icons/fa';
import { useLayerFocus } from '../../hooks/useUIEffects';
import { Month } from './Month';

interface DayPillProps {
  label: string;
  day: string;
  today: string;
  min?: string;
  onSelect: (day: string) => void;
  /** Cómo se escribe el día elegido. */
  children: string;
}

function DayPopover({
  label,
  onClose,
  children,
}: {
  label: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useLayerFocus(ref, true, onClose, 2);
  return (
    <>
      <div className="popover-outside" onClick={onClose} />
      <div ref={ref} className="day-popover" role="dialog" aria-label={label} tabIndex={-1}>
        {children}
      </div>
    </>
  );
}

/** Un día elegido, y el mes para cambiarlo. */
export function DayPill({ label, day, today, min = today, onSelect, children }: DayPillProps) {
  const [open, setOpen] = useState(false);
  return (
    <div className="day-pill">
      <button
        type="button"
        className="pill"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={`${label}: ${children}`}
        onClick={() => setOpen(true)}
      >
        <FaCalendarAlt aria-hidden /> {children}
      </button>
      {open && (
        <DayPopover label={`Elegir ${label.toLowerCase()}`} onClose={() => setOpen(false)}>
          <Month
            startOnDay
            selected={day}
            today={today}
            min={min}
            onSelect={next => {
              setOpen(false);
              onSelect(next);
            }}
          />
        </DayPopover>
      )}
    </div>
  );
}
