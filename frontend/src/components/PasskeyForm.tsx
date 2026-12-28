import { FormEvent, useEffect, useRef, useState } from 'react';
import { isSessionClosedError } from '../services/tokenStore';
import { getErrorCode, getRequestErrorMessage } from '../utils/errorMessages';
import { FieldError } from './FieldError';
import { codeReady, SecondStepCode } from './SecondStepCode';

interface PasskeyFormProps {
  text?: string;
  /** El nombre de partida. Sin él, no se pregunta. */
  initialName?: string;
  withPassword?: boolean;
  /** Pedir de entrada el código del segundo paso. Si no, solo si el servidor lo reclama. */
  withCode?: boolean;
  action: string;
  failure: string;
  danger?: boolean;
  /** `false` si la persona no quiso seguir: el formulario se queda abierto. */
  onSubmit: (
    name: string,
    password: string,
    signal: AbortSignal,
    code?: string
  ) => Promise<boolean>;
}

/** Lo que se pregunta para cambiar una passkey o el segundo paso. */
export function PasskeyForm({
  text,
  initialName,
  withPassword,
  withCode = false,
  action,
  failure,
  danger,
  onSubmit,
}: PasskeyFormProps) {
  const [name, setName] = useState(initialName ?? '');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [passwordError, setPasswordError] = useState('');
  const passwordInput = useRef<HTMLInputElement>(null);
  const [askCode, setAskCode] = useState(withCode);
  const [code, setCode] = useState('');
  const [codeError, setCodeError] = useState('');
  const codeInput = useRef<HTMLInputElement>(null);
  const leave = useRef(new AbortController());
  useEffect(() => {
    const controller = new AbortController();
    leave.current = controller;
    return () => controller.abort();
  }, []);

  const withName = initialName !== undefined;
  const ready =
    (!withName || !!name.trim()) && (!withPassword || !!password) && (!askCode || codeReady(code));
  // El campo del código puede acabar de aparecer
  useEffect(() => {
    if (codeError) codeInput.current?.focus();
  }, [codeError]);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!ready || busy) return;
    const { signal } = leave.current;
    setBusy(true);
    setMessage('');
    setError('');
    setPasswordError('');
    setCodeError('');
    try {
      const done = await onSubmit(name.trim(), password, signal, askCode ? code : undefined);
      if (signal.aborted || done) return;
      // Ese código ya se ha gastado
      setCode('');
      setMessage('No se ha añadido. Puedes intentarlo otra vez.');
    } catch (e) {
      if (signal.aborted || isSessionClosedError(e)) return;
      const reason = getErrorCode(e);
      if (reason === 'SECOND_STEP_CODE_NEEDED' || reason === 'SECOND_STEP_WRONG') {
        setAskCode(true);
        setCode('');
        setCodeError(getRequestErrorMessage(e, failure));
      } else if (reason === 'REAUTH_FAILED') {
        setPasswordError('Contraseña incorrecta');
        passwordInput.current?.focus();
      } else if ((e as Error).name === 'InvalidStateError')
        setError('Este dispositivo ya tiene una passkey de tu cuenta.');
      else setError(getRequestErrorMessage(e, failure));
    }
    setBusy(false);
  };

  return (
    <form className="read-key-form" onSubmit={submit}>
      {text && <p className="read-key-warning">{text}</p>}
      {withName && (
        <label className="read-key-field">
          Nombre
          <input
            value={name}
            maxLength={60}
            autoComplete="off"
            data-autofocus
            onChange={e => setName(e.target.value)}
          />
        </label>
      )}
      {withPassword && (
        <div className="read-key-field">
          <label htmlFor="passkey-password">Tu contraseña de Olympus</label>
          <input
            id="passkey-password"
            ref={passwordInput}
            type="password"
            autoComplete="current-password"
            data-autofocus={withName ? undefined : true}
            value={password}
            aria-invalid={!!passwordError}
            aria-describedby={passwordError ? 'passkey-password-error' : undefined}
            onChange={e => {
              setPassword(e.target.value);
              setPasswordError('');
            }}
          />
          <FieldError id="passkey-password-error" text={passwordError} />
        </div>
      )}
      {askCode && (
        <SecondStepCode
          id="passkey-code"
          className="read-key-field"
          value={code}
          onChange={next => {
            setCode(next);
            setCodeError('');
          }}
          input={codeInput}
          error={codeError}
        />
      )}
      <p className="read-keys-status" role="status">
        {message}
      </p>
      {error && (
        <p className="read-key-error" role="alert">
          {error}
        </p>
      )}
      <button
        type="submit"
        className={`btn ${danger ? 'btn-danger' : 'btn-primary'}`}
        disabled={!ready || busy}
        aria-busy={busy}
      >
        {action}
      </button>
    </form>
  );
}
