import { FormEvent, useEffect, useId, useRef, useState } from 'react';
import { Autonomy, LEVELS, ReadKey, readKeys } from '../services/readKeys';
import { isSessionClosedError } from '../services/tokenStore';
import { getErrorCode, getRequestErrorMessage } from '../utils/errorMessages';
import Dialog from './Dialog';
import { FieldError } from './FieldError';

const rank = (level: Autonomy) => LEVELS.findIndex(l => l.id === level);

/** Los cuatro niveles de lo que un asistente puede hacer sin preguntar. */
export function LevelOptions({
  value,
  onChange,
}: {
  value: Autonomy;
  onChange: (level: Autonomy) => void;
}) {
  const id = useId();
  return (
    <fieldset>
      <legend>Qué puede hacer solo</legend>
      {LEVELS.map(level => (
        <label key={level.id} className="read-key-option read-key-level">
          <input
            type="radio"
            name={id}
            checked={value === level.id}
            onChange={() => onChange(level.id)}
          />
          <span>
            {level.name} <small>{level.detail}</small>
          </span>
        </label>
      ))}
      {value === 'escribe' && (
        <p className="read-key-warning">
          Podrá cambiar tus notas sin preguntarte. Un texto engañoso dentro de una nota podría
          hacerle escribir algo falso.
        </p>
      )}
      <p className="read-key-warning">
        En ningún nivel borra, comparte, toca grupos ni sale de sus carpetas.
      </p>
    </fieldset>
  );
}

/** Cambia el nivel de una llave ya creada. Darle más permiso pide la contraseña; quitárselo, no. */
export function KeyLevelDialog({
  keyNow,
  onChanged,
  onClose,
}: {
  keyNow: ReadKey;
  onChanged: (key: ReadKey) => void;
  onClose: () => void;
}) {
  const [level, setLevel] = useState(keyNow.autonomy);
  const [password, setPassword] = useState('');
  const [asked, setAsked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [passwordError, setPasswordError] = useState('');
  const live = useRef(true);
  const passwordInput = useRef<HTMLInputElement>(null);
  const higher = rank(level) > rank(keyNow.autonomy);
  const needsPassword = higher || asked;

  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);
  useEffect(() => {
    if (asked) passwordInput.current?.focus();
  }, [asked]);

  const button = busy
    ? 'Guardando...'
    : needsPassword
      ? 'Subir el nivel'
      : level === keyNow.autonomy
        ? 'Guardar'
        : 'Bajar el nivel';
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy || level === keyNow.autonomy || (needsPassword && !password)) return;
    setBusy(true);
    setError('');
    setPasswordError('');
    try {
      const changed = await readKeys.setLevel(keyNow.id, level, needsPassword ? password : '');
      if (live.current) onChanged(changed);
    } catch (e) {
      if (!live.current || isSessionClosedError(e)) return;
      setBusy(false);
      const code = getErrorCode(e);
      if (code === 'REAUTH_FAILED') {
        setPasswordError('Contraseña incorrecta');
        passwordInput.current?.focus();
      } else if (code === 'PASSWORD_REQUIRED') {
        // El nivel se bajó en otra pantalla: lo que aquí era bajar, allí es subir
        setAsked(true);
        setPasswordError(
          'El nivel de esta llave ha cambiado. Para subirlo, escribe tu contraseña.'
        );
      } else setError(getRequestErrorMessage(e, 'No se ha podido cambiar el nivel.'));
    }
  };

  return (
    <Dialog title={`Nivel de «${keyNow.name}»`} onClose={onClose} sheet>
      <form className="read-key-form" onSubmit={submit}>
        <LevelOptions value={level} onChange={setLevel} />
        {needsPassword && (
          <div className="read-key-field">
            {higher && level !== 'escribe' && <p>Tendrá más permiso que ahora.</p>}
            <label htmlFor="key-level-password">Tu contraseña de Olympus</label>
            <input
              id="key-level-password"
              ref={passwordInput}
              type="password"
              autoComplete="current-password"
              value={password}
              aria-invalid={!!passwordError}
              aria-describedby={passwordError ? 'key-level-password-error' : undefined}
              onChange={e => {
                setPassword(e.target.value);
                setPasswordError('');
              }}
            />
            <FieldError id="key-level-password-error" text={passwordError} />
          </div>
        )}
        {error && (
          <p className="read-key-error" role="alert">
            {error}
          </p>
        )}
        <div className="read-key-buttons">
          <button type="button" className="btn" onClick={onClose}>
            Cancelar
          </button>
          <button
            type="submit"
            className="btn btn-primary"
            disabled={busy || level === keyNow.autonomy || (needsPassword && !password)}
          >
            {button}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
