import { RefObject, useState } from 'react';
import { FieldError } from './FieldError';
import '../styles/readKeys.css';

export const codeReady = (code: string) => code.trim().length >= 6;

interface SecondStepCodeProps {
  id: string;
  className: string;
  value: string;
  onChange: (code: string) => void;
  input: RefObject<HTMLInputElement>;
  error?: string;
}

/** El código del segundo paso: el de la aplicación o, si no está a mano, uno de rescate. */
export function SecondStepCode({
  id,
  className,
  value,
  onChange,
  input,
  error,
}: SecondStepCodeProps) {
  const [rescue, setRescue] = useState(false);
  return (
    <div className={className}>
      <label htmlFor={id}>{rescue ? 'Código de rescate' : 'Código de tu aplicación'}</label>
      <input
        id={id}
        ref={input}
        type="text"
        // Un código de rescate lleva letras: con el teclado de números no se puede escribir
        inputMode={rescue ? 'text' : 'numeric'}
        autoComplete={rescue ? 'off' : 'one-time-code'}
        autoCapitalize="characters"
        autoCorrect="off"
        spellCheck={false}
        maxLength={40}
        value={value}
        aria-invalid={!!error}
        aria-describedby={error ? `${id}-error` : undefined}
        onChange={e => onChange(e.target.value)}
      />
      <FieldError id={`${id}-error`} text={error} />
      <button
        type="button"
        className="second-step-switch"
        onClick={() => {
          setRescue(!rescue);
          onChange('');
          input.current?.focus();
        }}
      >
        {rescue ? 'Usar el código de la aplicación' : 'Usar un código de rescate'}
      </button>
    </div>
  );
}
