import { ReactNode, useId, useState } from 'react';
import { Link } from 'react-router-dom';
import { FaBan, FaBell, FaCheck, FaRedo } from 'react-icons/fa';
import { useFolders } from '../../contexts/FoldersContext';
import { usePush } from '../../hooks/usePush';
import type { TemplateText } from '../../types';
import { choosableFolders } from '../../utils/folders';
import { reminderText, repeatText, WEEKDAYS } from '../../utils/templates';
import Dialog from '../Dialog';
import '../../styles/inbox.css';

type Reminder = TemplateText['reminder'];
type Repeat = TemplateText['repeat'];

export interface Choice {
  key: string;
  label: string;
  detail?: string;
  icon: ReactNode;
  chosen?: boolean;
  onPick: () => void;
}

const same = (one: unknown, other: unknown) => JSON.stringify(one) === JSON.stringify(other);

export function Choices({ items }: { items: Choice[] }) {
  return (
    <ul className="inbox-choices">
      {items.map(({ key, label, detail, icon, chosen, onPick }) => (
        <li key={key}>
          <button type="button" aria-current={chosen || undefined} onClick={onPick}>
            {icon}
            <span>
              {label}
              {detail && <small>{detail}</small>}
            </span>
            {chosen && <FaCheck aria-hidden className="choice-mark" />}
          </button>
        </li>
      ))}
    </ul>
  );
}

/** Una hoja con un campo: el nombre de una plantilla o una pregunta. */
export function TextSheet({
  title,
  label,
  value = '',
  maxLength,
  placeholder,
  help,
  submit,
  disabled = false,
  empty,
  onDone,
  onClose,
  children,
}: {
  title: string;
  label: string;
  value?: string;
  maxLength: number;
  placeholder?: string;
  help?: string;
  submit: string;
  disabled?: boolean;
  /** Qué decir si se deja en blanco. */
  empty: string;
  onDone: (value: string) => void;
  onClose: () => void;
  /** Entre el campo y los botones. */
  children?: ReactNode;
}) {
  const id = useId();
  const [text, setText] = useState(value);
  const [error, setError] = useState('');
  return (
    <Dialog sheet title={title} onClose={onClose}>
      <form
        className="template-form"
        onSubmit={event => {
          event.preventDefault();
          const written = text.trim();
          if (!written) return setError(empty);
          onDone(written);
        }}
      >
        {help && <p className="quiet-text">{help}</p>}
        <label htmlFor={id}>{label}</label>
        <input
          id={id}
          data-autofocus=""
          value={text}
          maxLength={maxLength}
          placeholder={placeholder}
          aria-invalid={!!error || undefined}
          aria-describedby={error ? `${id}-error` : undefined}
          onFocus={event => event.target.select()}
          onChange={event => {
            setText(event.target.value);
            setError('');
          }}
        />
        {error && (
          <p id={`${id}-error`} role="alert" className="field-error">
            {error}
          </p>
        )}
        {children}
        <button type="submit" className="btn-primary" disabled={disabled}>
          {submit}
        </button>
        <button type="button" onClick={onClose}>
          Cancelar
        </button>
      </form>
    </Dialog>
  );
}

export function FolderSheet({
  value,
  onPick,
  onClose,
}: {
  value: number | null;
  onPick: (folderId: number | null) => void;
  onClose: () => void;
}) {
  const { groups } = useFolders();
  return (
    <Dialog sheet title="¿En qué carpeta?" onClose={onClose}>
      <Choices
        items={[
          ...choosableFolders(groups).map(({ id, name, color }) => ({
            key: id,
            label: name,
            icon: <span className="nav-dot" style={{ backgroundColor: color }} />,
            chosen: id === String(value),
            onPick: () => onPick(Number(id)),
          })),
          {
            key: 'none',
            label: 'Sin carpeta',
            icon: <span className="nav-dot inbox-no-folder" />,
            chosen: value === null,
            onPick: () => onPick(null),
          },
        ]}
      />
    </Dialog>
  );
}

const REMINDERS: NonNullable<Reminder>[] = [
  { days: 0, time: '18:00' },
  { days: 1, time: '09:00' },
  { days: 7, time: '09:00' },
];

export function ReminderSheet({
  value,
  onPick,
  onClose,
}: {
  value: Reminder;
  onPick: (reminder: Reminder) => void;
  onClose: () => void;
}) {
  const id = useId();
  const [days, setDays] = useState(String(value?.days ?? 2));
  const [time, setTime] = useState(value?.time ?? '09:00');
  const offered = value && !REMINDERS.some(item => same(item, value)) ? [value] : [];
  return (
    <Dialog sheet title="¿Le pongo un recordatorio?" onClose={onClose}>
      <Choices
        items={[
          {
            key: 'none',
            label: 'Ninguno',
            icon: <FaBan aria-hidden />,
            chosen: !value,
            onPick: () => onPick(null),
          },
          ...[...REMINDERS, ...offered].map(reminder => ({
            key: reminderText(reminder),
            label: reminderText(reminder),
            icon: <FaBell aria-hidden />,
            chosen: same(reminder, value),
            onPick: () => onPick(reminder),
          })),
        ]}
      />
      <form
        className="template-other"
        onSubmit={event => {
          event.preventDefault();
          onPick({ days: Number(days), time });
        }}
      >
        <h3>Otro momento</h3>
        <div>
          <label htmlFor={`${id}-days`}>Días después</label>
          <input
            id={`${id}-days`}
            type="number"
            inputMode="numeric"
            min={0}
            max={365}
            step={1}
            required
            value={days}
            onChange={event => setDays(event.target.value)}
          />
        </div>
        <div>
          <label htmlFor={`${id}-time`}>Hora</label>
          <input
            id={`${id}-time`}
            type="time"
            required
            value={time}
            onChange={event => setTime(event.target.value.slice(0, 5))}
          />
        </div>
        <button type="submit">Poner</button>
      </form>
    </Dialog>
  );
}

const REPEATS: NonNullable<Repeat>[] = [
  { every: 'daily', day: null, time: '08:30' },
  { every: 'weekly', day: 4, time: '17:00' },
  { every: 'monthly', day: 1, time: '09:00' },
];

export function RepeatSheet({
  value,
  onPick,
  onClose,
}: {
  value: Repeat;
  onPick: (repeat: Repeat) => void;
  onClose: () => void;
}) {
  const id = useId();
  const { account } = usePush();
  const [every, setEvery] = useState<NonNullable<Repeat>['every']>(value?.every ?? 'weekly');
  const [day, setDay] = useState(value?.day ?? 1);
  const [time, setTime] = useState(value?.time ?? '09:00');
  const offered = value && !REPEATS.some(item => same(item, value)) ? [value] : [];
  return (
    <Dialog sheet title="¿Cada cuánto se empieza?" onClose={onClose}>
      <p className="quiet-text">
        Te llega un aviso y, al tocarlo, la nota se abre ya empezada. Si no lo tocas, no se crea
        nada.
      </p>
      {account && !account.devices.length && (
        <p className="template-warning">
          Ningún aparato tuyo recibe avisos todavía, así que no te llegará.{' '}
          <Link to="/settings">Actívalos en Mi cuenta</Link>
        </p>
      )}
      <Choices
        items={[
          {
            key: 'none',
            label: 'Nunca',
            icon: <FaBan aria-hidden />,
            chosen: !value,
            onPick: () => onPick(null),
          },
          ...[...REPEATS, ...offered].map(repeat => ({
            key: repeatText(repeat),
            label: repeatText(repeat),
            icon: <FaRedo aria-hidden />,
            chosen: same(repeat, value),
            onPick: () => onPick(repeat),
          })),
        ]}
      />
      <form
        className="template-other"
        onSubmit={event => {
          event.preventDefault();
          onPick({ every, day: every === 'daily' ? null : day, time });
        }}
      >
        <h3>Otro momento</h3>
        <div>
          <label htmlFor={`${id}-every`}>Cada</label>
          <select
            id={`${id}-every`}
            value={every}
            onChange={event => {
              setEvery(event.target.value as typeof every);
              setDay(1);
            }}
          >
            <option value="daily">Día</option>
            <option value="weekly">Semana</option>
            <option value="monthly">Mes</option>
          </select>
        </div>
        {every !== 'daily' && (
          <div>
            <label htmlFor={`${id}-day`}>Día</label>
            <select
              id={`${id}-day`}
              value={day}
              onChange={event => setDay(Number(event.target.value))}
            >
              {every === 'weekly'
                ? WEEKDAYS.map((name, index) => (
                    <option key={name} value={index + 1}>
                      {name}
                    </option>
                  ))
                : Array.from({ length: 31 }, (_, index) => (
                    <option key={index} value={index + 1}>
                      {index + 1}
                    </option>
                  ))}
            </select>
          </div>
        )}
        <div>
          <label htmlFor={`${id}-time`}>Hora</label>
          <input
            id={`${id}-time`}
            type="time"
            required
            value={time}
            onChange={event => setTime(event.target.value.slice(0, 5))}
          />
        </div>
        <button type="submit">Poner</button>
      </form>
    </Dialog>
  );
}
