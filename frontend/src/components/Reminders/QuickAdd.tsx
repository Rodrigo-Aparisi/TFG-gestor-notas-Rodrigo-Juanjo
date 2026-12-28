import { FormEvent, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { FaArrowUp, FaEllipsisH, FaTimes } from 'react-icons/fa';
import { useNow } from '../../hooks/useNow';
import { usePushVia } from '../../hooks/usePush';
import { isSessionClosedError } from '../../services/tokenStore';
import type { ReminderInput } from '../../types';
import { getFriendlyErrorMessage } from '../../utils/errorMessages';
import { DayPill } from './DayPill';
import { readDate } from './readDate';
import { addDays, atTime, dayName, dayOf, timeOf } from './reminderDates';
import { ReminderDraft, usualNotice } from './reminderForm';

export interface QuickDraft {
  title: string;
  /** null: el que enseña la página. */
  day: string | null;
  /** Las palabras de la fecha que se ha dejado como texto, hasta que se borre o se escriba otra. */
  refused?: string;
}
export const EMPTY_DRAFT: QuickDraft = { title: '', day: null };

interface QuickAddProps {
  draft: QuickDraft;
  day: string;
  today: string;
  wide: boolean;
  /** Otro texto de ayuda, donde el de siempre no cabe. */
  placeholder?: string;
  submitLabel?: string;
  onChange: (draft: QuickDraft) => void;
  onSave: (input: ReminderInput) => Promise<unknown>;
  /** Con lo que se ha entendido de lo escrito. */
  onMore: (draft: ReminderDraft) => void;
}

/** Escribir, con su día y su hora si se quiere, y dar a Intro. Lo demás, en "Más opciones". */
export function QuickAdd({
  draft,
  day,
  today,
  wide,
  placeholder,
  submitLabel = 'Guardar',
  onChange,
  onSave,
  onMore,
}: QuickAddProps) {
  const { devices } = usePushVia();
  const now = useNow();
  const [saving, setSaving] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const found = readDate(draft.title, now);
  const read = found && found.words !== draft.refused ? found : null;
  const title = read?.title ?? draft.title.trim();
  const time = read?.time ?? null;
  // Una hora sin día es la próxima vez que sea esa hora, o la del día que se está mirando.
  const next = time && day === today && atTime(today, time) <= now ? addDays(today, 1) : day;
  const chosen = draft.day ?? read?.day ?? next;
  // Lo que se va a guardar: la noche en que se adelanta el reloj, las 02:30 son las 03:30.
  const at = atTime(chosen, time ?? undefined);
  const when = dayName(dayOf(at), today) + (time ? `, ${timeOf(at)}` : '');

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (!title) return input.current?.focus();
    if (saving) return;
    setSaving(true);
    try {
      const { notice, via } = usualNotice({ day: chosen, time }, devices, new Date());
      await onSave({
        title,
        dateTime: at,
        hasTime: time !== null,
        sendEmail: via.email,
        sendPush: via.push,
        ...(notice !== null && { noticeBefore: notice }),
      });
      onChange(EMPTY_DRAFT);
      toast.success(`Recordatorio creado: ${when.toLowerCase()}`);
    } catch (error) {
      if (!isSessionClosedError(error))
        toast.error(getFriendlyErrorMessage(error, 'No se pudo crear el recordatorio'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <form className={`quick-add${read ? ' has-date' : ''}`} onSubmit={event => void save(event)}>
      <input
        ref={input}
        aria-label="Nuevo recordatorio"
        placeholder={placeholder ?? (wide ? 'Nuevo recordatorio...' : 'Añadir...')}
        enterKeyHint="done"
        maxLength={200}
        value={draft.title}
        readOnly={saving}
        onChange={({ target: { value } }) =>
          onChange({
            ...draft,
            title: value,
            refused: readDate(value, now) ? draft.refused : undefined,
          })
        }
      />
      {/* El botón del día cambia sin que se note de oídas. */}
      <span role="status" className="sr-only" aria-label="Fecha entendida">
        {read && when}
      </span>
      <DayPill
        label="Día"
        day={chosen}
        today={today}
        onSelect={next => onChange({ ...draft, day: next })}
      >
        {when}
      </DayPill>
      {read && (
        <button
          type="button"
          className="round-button"
          aria-label="Dejar la fecha como texto"
          onClick={() => {
            onChange({ ...draft, refused: read.words });
            input.current?.focus();
          }}
        >
          <FaTimes aria-hidden />
        </button>
      )}
      <button
        type="button"
        className="round-button"
        aria-label="Más opciones"
        onClick={() => onMore({ title, day: chosen, time })}
      >
        <FaEllipsisH aria-hidden />
      </button>
      <button type="submit" className="btn-primary" aria-label={submitLabel} disabled={saving}>
        <span>{submitLabel}</span>
        <FaArrowUp aria-hidden />
      </button>
    </form>
  );
}
