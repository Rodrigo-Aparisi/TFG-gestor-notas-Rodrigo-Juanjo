import { FormEvent, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { FaArrowUp, FaEllipsisH } from 'react-icons/fa';
import { usePushVia } from '../../hooks/usePush';
import { isSessionClosedError } from '../../services/tokenStore';
import type { ReminderInput } from '../../types';
import { getFriendlyErrorMessage } from '../../utils/errorMessages';
import { DayPill } from './DayPill';
import { atTime, dayName } from './reminderDates';
import { usualNotice } from './reminderForm';

export interface QuickDraft {
  title: string;
  /** null: el que enseña la página. */
  day: string | null;
}
export const EMPTY_DRAFT: QuickDraft = { title: '', day: null };

interface QuickAddProps {
  draft: QuickDraft;
  day: string;
  today: string;
  wide: boolean;
  submitLabel?: string;
  onChange: (draft: QuickDraft) => void;
  onSave: (input: ReminderInput) => Promise<unknown>;
  onMore: () => void;
}

/** Escribir y dar a Intro: un recordatorio de todo el día. Lo demás, en "Más opciones". */
export function QuickAdd({
  draft,
  day,
  today,
  wide,
  submitLabel = 'Guardar',
  onChange,
  onSave,
  onMore,
}: QuickAddProps) {
  const { devices } = usePushVia();
  const [saving, setSaving] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const chosen = draft.day ?? day;
  const title = draft.title.trim();

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (!title) return input.current?.focus();
    if (saving) return;
    setSaving(true);
    try {
      const { notice, via } = usualNotice({ day: chosen, time: null }, devices, new Date());
      await onSave({
        title,
        dateTime: atTime(chosen),
        hasTime: false,
        sendEmail: via.email,
        sendPush: via.push,
        ...(notice !== null && { noticeBefore: notice }),
      });
      onChange(EMPTY_DRAFT);
      toast.success(`Recordatorio creado: ${dayName(chosen, today).toLowerCase()}`);
    } catch (error) {
      if (!isSessionClosedError(error))
        toast.error(getFriendlyErrorMessage(error, 'No se pudo crear el recordatorio'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <form className="quick-add" onSubmit={event => void save(event)}>
      <input
        ref={input}
        aria-label="Nuevo recordatorio"
        placeholder={wide ? 'Nuevo recordatorio...' : 'Añadir...'}
        enterKeyHint="done"
        maxLength={200}
        value={draft.title}
        readOnly={saving}
        onChange={event => onChange({ ...draft, title: event.target.value })}
      />
      <DayPill
        label="Día"
        day={chosen}
        today={today}
        onSelect={next => onChange({ ...draft, day: next })}
      >
        {dayName(chosen, today)}
      </DayPill>
      <button type="button" className="round-button" aria-label="Más opciones" onClick={onMore}>
        <FaEllipsisH aria-hidden />
      </button>
      <button type="submit" className="btn-primary" aria-label={submitLabel} disabled={saving}>
        <span>{submitLabel}</span>
        <FaArrowUp aria-hidden />
      </button>
    </form>
  );
}
