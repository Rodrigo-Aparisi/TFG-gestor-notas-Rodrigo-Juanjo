import { useId, useState } from 'react';
import { atTime } from './reminderDates';
import '../../styles/inbox.css';

/** Un día y una hora cualesquiera, que no hayan pasado. */
export function OtherMoment({
  submit,
  disabled,
  onPick,
}: {
  submit: string;
  disabled?: boolean;
  onPick: (date: Date) => void;
}) {
  const id = useId();
  const [other, setOther] = useState('');
  const [error, setError] = useState('');
  return (
    <form
      className="inbox-other"
      onSubmit={event => {
        event.preventDefault();
        const [day, time] = other.split('T');
        if (!day || !time) return setError('Elige el día y la hora');
        const date = atTime(day, time.slice(0, 5));
        if (date <= new Date()) return setError('Ese momento ya ha pasado');
        onPick(date);
      }}
    >
      <label htmlFor={id}>Otro momento</label>
      <div>
        <input
          id={id}
          type="datetime-local"
          value={other}
          aria-describedby={error ? `${id}-error` : undefined}
          onChange={event => {
            setOther(event.target.value);
            setError('');
          }}
        />
        <button type="submit" disabled={disabled}>
          {submit}
        </button>
      </div>
      {error && (
        <p id={`${id}-error`} role="alert" className="field-error">
          {error}
        </p>
      )}
    </form>
  );
}
