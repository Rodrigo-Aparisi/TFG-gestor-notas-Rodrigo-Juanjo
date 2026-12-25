import { FormEvent, useEffect, useRef, useState } from 'react';
import { FaArrowLeft, FaCheck, FaTimes, FaTrash } from 'react-icons/fa';
import { useFolders } from '../../contexts/FoldersContext';
import { usePushVia } from '../../hooks/usePush';
import { useWide } from '../../hooks/useWide';
import { useLayerFocus } from '../../hooks/useUIEffects';
import { isSessionClosedError } from '../../services/tokenStore';
import type { Reminder } from '../../types';
import { CODE_MESSAGES, getFriendlyErrorMessage } from '../../utils/errorMessages';
import { choosableFolders } from '../../utils/folders';
import { ActionMenu } from '../ActionMenu';
import { DialogBackdrop } from '../Dialog';
import { DayPill } from './DayPill';
import { Month } from './Month';
import { NotePicker } from './NotePicker';
import { addDays, atTime, dayOf, isPending, longDay, timeOf } from './reminderDates';
import {
  canRepeat,
  errorsIn,
  FieldErrors,
  fieldsOf,
  type InputFor,
  inputFor,
  isLoose,
  newFields,
  noticesFor,
  rebase,
  ReminderDraft,
  ReminderFields,
  same,
  setDay,
  setNotice,
  setTime,
  setVia,
  Via,
  withUsual,
} from './reminderForm';
import { RepeatFields } from './RepeatFields';
import { StepsEditor } from './StepsEditor';
import '../../styles/reminderEditor.css';

interface ReminderEditorProps {
  /** null: uno nuevo, que empieza con `draft`. */
  reminder: Reminder | null;
  draft: ReminderDraft;
  now: Date;
  onDirty: (dirty: boolean) => void;
  onClose: () => void;
  /** Guarda y cierra. Si falla, lo escrito sigue aquí. */
  onSave: (inputFor: InputFor, scope?: 'one') => Promise<void>;
  onDelete?: (scope?: 'one' | 'all') => Promise<void>;
  /** Completa o recupera, y cierra; antes guarda lo que haya cambiado. */
  onToggle?: (inputFor: InputFor | null, scope?: 'one') => Promise<void>;
  returnFocus?: () => HTMLElement | null;
}

const VIAS: [keyof Via, string][] = [
  ['push', 'Dispositivo'],
  ['email', 'Correo'],
];
const viaHint = ({ push, email }: Via) =>
  push && email
    ? 'Llega a los dos sitios.'
    : push
      ? 'Suena en tus aparatos con avisos activados. Si no queda ninguno, te llega por correo.'
      : 'Solo te llega un correo.';

const two = (value: number) => String(value).padStart(2, '0');
const HOURS = Array.from({ length: 24 }, (_, hour) => two(hour));
const MINUTES = Array.from({ length: 12 }, (_, index) => two(index * 5));
/** La hora que se propone: la siguiente en punto si es hoy; otro día, las nueve. */
const suggestedTime = (day: string, now: Date) => {
  const hour = Number(timeOf(now).slice(0, 2));
  return day !== dayOf(now) ? '09:00' : hour === 23 ? '23:55' : `${two(hour + 1)}:00`;
};
/** El aparato está en otra zona: su reloj no marca la hora que se elige aquí. */
const isElsewhere = (day: string, time: string) => {
  const date = atTime(day, time);
  return `${two(date.getHours())}:${two(date.getMinutes())}` !== timeOf(date);
};

function TimeFields({ time, onChange }: { time: string; onChange: (time: string) => void }) {
  const [hour, minute] = time.split(':');
  const minutes = MINUTES.includes(minute) ? MINUTES : [...MINUTES, minute].sort();
  return (
    <div className="time-fields">
      <select
        aria-label="Hora"
        value={hour}
        onChange={event => onChange(`${event.target.value}:${minute}`)}
      >
        {HOURS.map(value => (
          <option key={value}>{value}</option>
        ))}
      </select>
      <span aria-hidden>:</span>
      <select
        aria-label="Minutos"
        value={minute}
        onChange={event => onChange(`${hour}:${event.target.value}`)}
      >
        {minutes.map(value => (
          <option key={value}>{value}</option>
        ))}
      </select>
    </div>
  );
}

/** Un recordatorio abierto, con todo lo que se le puede poner. */
export function ReminderEditor({
  reminder,
  draft,
  now,
  onDirty,
  onClose,
  onSave,
  onDelete,
  onToggle,
  returnFocus,
}: ReminderEditorProps) {
  const { offered, devices } = usePushVia();
  // El aviso que se pone solo cambia con el día y la hora hasta que se elige uno.
  const [noticeTouched, setNoticeTouched] = useState(false);
  // Lo último que se sabe de él: con eso se compara lo escrito.
  const [base, setBase] = useState(() => ({
    reminder,
    fields: reminder ? fieldsOf(reminder) : withUsual(newFields(draft), devices, new Date()),
  }));
  const { reminder: original, fields: initial } = base;
  const [fields, setFields] = useState<ReminderFields>(initial);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [failed, setFailed] = useState('');
  const [working, setWorking] = useState(false);
  // Al mover uno que se repite sin tocar la repetición no se sabe si es solo esta vez.
  const [ruleTouched, setRuleTouched] = useState(false);
  const [asking, setAsking] = useState<'save' | 'toggle' | null>(null);
  if (reminder && original !== reminder) {
    // Lo que llega con el editor abierto no pisa lo que se ha escrito.
    const next = rebase(fields, initial, reminder);
    setBase({ reminder, fields: fieldsOf(reminder) });
    setFields(next);
    if (fields.repeat && !next.repeat && !same(fields.repeat, initial.repeat))
      setFailed(CODE_MESSAGES.REMINDER_NOT_CURRENT);
  }
  const panel = useRef<HTMLDivElement>(null);
  const title = useRef<HTMLTextAreaElement>(null);
  const wide = useWide();
  const { groups } = useFolders();
  const today = dayOf(now);
  const before = original && initial;
  const pending = !original || isPending(original);
  const dirty = !same(fields, initial);
  const close = () => {
    if (!working) onClose();
  };
  useLayerFocus(panel, true, close, 1, returnFocus);
  useEffect(() => onDirty(dirty), [dirty, onDirty]);

  const change = (next: ReminderFields) => {
    // Lo que se escribiera mientras guarda se perdería al cerrarse.
    if (working) return;
    const moved = next.day !== fields.day || next.time !== fields.time;
    setFields(!original && !noticeTouched && moved ? withUsual(next, devices, new Date()) : next);
    setErrors({});
    setAsking(null);
  };
  const changeNotice = (next: ReminderFields) => {
    setNoticeTouched(true);
    change(next);
  };
  const set = (patch: Partial<ReminderFields>) => change({ ...fields, ...patch });

  const run = async (work: () => Promise<void>, message: string) => {
    if (working) return;
    setWorking(true);
    setFailed('');
    try {
      await work();
    } catch (error) {
      if (!isSessionClosedError(error)) setFailed(getFriendlyErrorMessage(error, message));
      setWorking(false);
    }
  };
  const valid = () => {
    const found = errorsIn(fields, before, pending, new Date());
    setErrors(found);
    if (found.title) title.current?.focus();
    return !found.title && !found.when;
  };
  const save = (event: FormEvent) => {
    event.preventDefault();
    if (before && !dirty) return close();
    if (valid()) askOr('save');
  };
  const toggle = () => {
    if (!dirty) complete(null);
    else if (valid()) askOr('toggle');
  };
  /** Completar también guarda lo escrito: la pregunta es la misma. */
  const askOr = (what: 'save' | 'toggle') => {
    const moved = fields.day !== initial.day || fields.time !== initial.time;
    if (original?.repeat && pending && fields.repeat && moved && !ruleTouched) setAsking(what);
    else send(what, fields);
  };
  const send = (what: 'save' | 'toggle', written: ReminderFields, scope?: 'one') => {
    const input = inputFor(written, before);
    if (what === 'toggle') complete(input, scope);
    else void run(() => onSave(input, scope), 'No se pudo guardar');
  };
  const complete = (input: Parameters<NonNullable<typeof onToggle>>[0], scope?: 'one') =>
    void run(() => onToggle!(input, scope), 'No se pudo cambiar el recordatorio');
  const remove = (scope?: 'one' | 'all') =>
    void run(() => onDelete!(scope), 'No se pudo borrar el recordatorio');

  const firstAnswer = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (asking) firstAnswer.current?.focus();
  }, [asking]);
  const moveAllText =
    fields.day === initial.day
      ? 'Cambia la hora de toda la repetición.'
      : 'Cambia el día de toda la repetición.';

  const notices = noticesFor(fields);
  const folders = choosableFolders(groups);
  const days: [string, string][] = [
    ['Hoy', today],
    ['Mañana', addDays(today, 1)],
    ['En una semana', addDays(today, 7)],
  ];
  // Se parte de la repetición que tenía: ir probando días no los va sumando.
  const pickDay = (day: string) =>
    change(setDay(ruleTouched ? fields : { ...fields, repeat: initial.repeat }, day));
  // Uno atrasado conserva su día, aunque ya no se pueda elegir.
  const time = (
    <div className="field-row">
      <span id="reminder-time">Hora</span>
      <div className="field-values" role="group" aria-labelledby="reminder-time">
        <label className="all-day">
          <input
            type="checkbox"
            checked={fields.time === null}
            onChange={event =>
              change(setTime(fields, event.target.checked ? null : suggestedTime(fields.day, now)))
            }
          />
          Todo el día
        </label>
        {fields.time !== null && (
          <TimeFields time={fields.time} onChange={next => change(setTime(fields, next))} />
        )}
        {fields.time !== null && isElsewhere(fields.day, fields.time) && (
          <span className="quiet-text">Hora de Madrid</span>
        )}
      </div>
    </div>
  );
  const whenError = errors.when && (
    <p role="alert" className="field-error">
      {errors.when}
    </p>
  );

  return (
    <DialogBackdrop className="reminder-backdrop" onClose={close}>
      <div
        ref={panel}
        className="reminder-editor"
        role="dialog"
        aria-modal="true"
        aria-label={original ? `Recordatorio: ${original.title}` : 'Nuevo recordatorio'}
        tabIndex={-1}
      >
        <div className="editor-bar">
          <button type="button" className="round-button" aria-label="Cerrar" onClick={close}>
            {wide ? <FaTimes aria-hidden /> : <FaArrowLeft aria-hidden />}
          </button>
          {original &&
            onDelete &&
            (original.repeat && pending ? (
              <ActionMenu
                label="Borrar"
                icon={<FaTrash aria-hidden />}
                items={[
                  { label: 'Saltar solo esta vez', onSelect: () => remove('one') },
                  {
                    label: 'Borrar todas las que quedan',
                    danger: true,
                    onSelect: () => remove('all'),
                  },
                ]}
              />
            ) : (
              <button
                type="button"
                className="round-button"
                aria-label="Borrar"
                onClick={() => remove()}
              >
                <FaTrash aria-hidden />
              </button>
            ))}
        </div>
        <form onSubmit={save} noValidate aria-busy={working}>
          <div className="editor-body">
            <div className="editor-main">
              <div className="editor-title">
                {original && onToggle && (
                  <button
                    type="button"
                    role="checkbox"
                    className="reminder-check"
                    aria-checked={!pending}
                    aria-label={`Completar: ${original.title}`}
                    onClick={toggle}
                  >
                    <span>
                      <FaCheck aria-hidden />
                    </span>
                  </button>
                )}
                <textarea
                  ref={title}
                  rows={1}
                  data-autofocus={original ? undefined : true}
                  aria-label="Título del recordatorio"
                  aria-invalid={!!errors.title}
                  aria-describedby={errors.title ? 'reminder-title-error' : undefined}
                  placeholder="¿Qué quieres recordar?"
                  enterKeyHint="done"
                  maxLength={200}
                  value={fields.title}
                  onChange={event => set({ title: event.target.value.replace(/\n/g, ' ') })}
                  onKeyDown={event => {
                    if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
                    event.preventDefault();
                    event.currentTarget.form?.requestSubmit();
                  }}
                />
              </div>
              {errors.title && (
                <p id="reminder-title-error" role="alert" className="field-error">
                  {errors.title}
                </p>
              )}
              <textarea
                className="editor-details"
                aria-label="Detalles"
                placeholder="Detalles: lugar, teléfono, enlaces..."
                maxLength={1000}
                rows={3}
                value={fields.description}
                onChange={event => set({ description: event.target.value })}
              />
              <StepsEditor steps={fields.steps} onChange={steps => set({ steps })} />
              {pending && isLoose(original) && (
                <p className="quiet-text">
                  Es una vez sin hacer de uno que se repite. Lo que cambies aquí solo afecta a esta.
                </p>
              )}
              {!wide && (
                <>
                  <div className="field-row">
                    <span>Fecha</span>
                    <div className="field-values">
                      <DayPill label="Fecha" day={fields.day} today={today} onSelect={pickDay}>
                        {longDay(fields.day)}
                      </DayPill>
                      {whenError}
                    </div>
                  </div>
                  {time}
                </>
              )}
              {canRepeat(original) && (
                <RepeatFields
                  fields={fields}
                  reminder={original}
                  today={today}
                  onChange={next => {
                    setRuleTouched(true);
                    change(next);
                  }}
                />
              )}
              <div className="field-row">
                <label htmlFor="reminder-notice">Avisar</label>
                <div className="field-values">
                  <select
                    id="reminder-notice"
                    value={fields.notice ?? ''}
                    onChange={event =>
                      changeNotice(
                        setNotice(
                          fields,
                          event.target.value === '' ? null : Number(event.target.value),
                          { push: devices, email: !devices }
                        )
                      )
                    }
                  >
                    <option value="">Sin aviso</option>
                    {notices.map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              {fields.notice !== null && (offered || fields.via.push) && (
                <div className="field-row" role="group" aria-labelledby="reminder-via">
                  <span id="reminder-via">Por dónde</span>
                  <div className="field-values">
                    {VIAS.map(([via, label]) => (
                      <button
                        key={via}
                        type="button"
                        className="pill"
                        aria-pressed={fields.via[via]}
                        onClick={() => changeNotice(setVia(fields, { [via]: !fields.via[via] }))}
                      >
                        {label}
                      </button>
                    ))}
                    <p className="reminder-hint">{viaHint(fields.via)}</p>
                  </div>
                </div>
              )}
              <div className="field-row">
                <label htmlFor="reminder-folder">Carpeta</label>
                <div className="field-values">
                  <select
                    id="reminder-folder"
                    value={fields.folderId ?? ''}
                    onChange={event =>
                      set({ folderId: event.target.value ? Number(event.target.value) : null })
                    }
                  >
                    <option value="">Sin carpeta</option>
                    {fields.folderId !== null &&
                      !folders.some(folder => folder.id === String(fields.folderId)) && (
                        <option value={fields.folderId}>La que tenía</option>
                      )}
                    {folders.map(folder => (
                      <option key={folder.id} value={folder.id}>
                        {folder.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="field-row">
                <span>Nota</span>
                <div className="field-values">
                  <NotePicker
                    note={fields.note}
                    openable={!!original && !dirty}
                    onChange={note => set({ note })}
                  />
                </div>
              </div>
            </div>
            {wide && (
              <div className="editor-when">
                <div className="quick-days">
                  {days.map(([label, day]) => (
                    <button
                      key={label}
                      type="button"
                      className="pill"
                      aria-pressed={fields.day === day}
                      onClick={() => pickDay(day)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <p className="editor-day">{longDay(fields.day)}</p>
                <Month selected={fields.day} today={today} min={today} onSelect={pickDay} />
                {whenError}
                {time}
              </div>
            )}
          </div>
          <div className="editor-foot">
            {failed && (
              <p role="alert" className="field-error">
                {failed}
              </p>
            )}
            {asking ? (
              <div
                className="move-scope"
                role="group"
                aria-label="Este recordatorio se repite. ¿Qué quieres cambiar?"
              >
                <button
                  ref={firstAnswer}
                  type="button"
                  disabled={working}
                  onClick={() => send(asking, { ...fields, repeat: initial.repeat }, 'one')}
                >
                  <strong>Solo esta vez</strong>
                  <span>Las siguientes se quedan en su día.</span>
                </button>
                <button type="button" disabled={working} onClick={() => send(asking, fields)}>
                  <strong>Esta y las siguientes</strong>
                  <span>{moveAllText}</span>
                </button>
              </div>
            ) : (
              <button type="submit" className="btn-primary" disabled={working}>
                {working ? 'Guardando...' : 'Guardar'}
              </button>
            )}
          </div>
        </form>
      </div>
    </DialogBackdrop>
  );
}
