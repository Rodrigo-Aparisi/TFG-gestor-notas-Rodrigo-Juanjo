import { FormEvent, useEffect, useRef, useState } from 'react';
import { Autonomy, KeyFolder, KeyPurpose, ReadKey, readKeys } from '../services/readKeys';
import { isSessionClosedError } from '../services/tokenStore';
import { getErrorCode, getRequestErrorMessage } from '../utils/errorMessages';
import { FieldError } from './FieldError';
import { LevelOptions } from './KeyLevel';

/** Para qué es la llave, qué notas alcanza y cuánto dura. Pide la contraseña porque abre las notas a otro programa. */
export function ReadKeyForm({
  onCreated,
}: {
  onCreated: (created: { key: ReadKey; token: string }) => void;
}) {
  const [purpose, setPurpose] = useState<KeyPurpose>('asistente');
  const [name, setName] = useState('');
  const [days, setDays] = useState(90);
  const [allNotes, setAllNotes] = useState(true);
  const [folders, setFolders] = useState<KeyFolder[] | null>(null);
  const [chosen, setChosen] = useState<number[]>([]);
  const [reminders, setReminders] = useState(false);
  const [autonomy, setAutonomy] = useState<Autonomy>('lee');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [passwordError, setPasswordError] = useState('');
  const live = useRef(true);
  const passwordInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    live.current = true;
    readKeys.folders().then(
      found => live.current && setFolders(found),
      e => {
        if (live.current && !isSessionClosedError(e))
          setError('No se han podido cargar tus carpetas. Cierra y vuelve a abrir esta ventana.');
      }
    );
    return () => {
      live.current = false;
    };
  }, []);

  const obsidian = purpose === 'obsidian';
  const ready = !!name.trim() && !!password && (allNotes || chosen.length > 0);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!ready || busy) return;
    setBusy(true);
    setError('');
    setPasswordError('');
    try {
      const created = await readKeys.create({
        name: name.trim(),
        purpose,
        days,
        allNotes,
        folderIds: allNotes ? [] : chosen,
        reminders: !obsidian && reminders,
        autonomy: obsidian ? 'lee' : autonomy,
        password,
      });
      if (live.current) onCreated(created);
    } catch (e) {
      if (!live.current || isSessionClosedError(e)) return;
      setBusy(false);
      if (getErrorCode(e) === 'REAUTH_FAILED') {
        setPasswordError('Contraseña incorrecta');
        passwordInput.current?.focus();
      } else setError(getRequestErrorMessage(e, 'No se ha podido crear la llave.'));
    }
  };

  return (
    <form className="read-key-form" onSubmit={submit}>
      <fieldset>
        <legend>Para qué es</legend>
        <label className="read-key-option">
          <input
            type="radio"
            name="read-key-purpose"
            checked={!obsidian}
            onChange={() => setPurpose('asistente')}
          />
          Un asistente, como Claude
        </label>
        <label className="read-key-option">
          <input
            type="radio"
            name="read-key-purpose"
            checked={obsidian}
            onChange={() => setPurpose('obsidian')}
          />
          Obsidian: lee y también cambia
        </label>
        {obsidian && (
          <p className="read-key-warning">
            Quien tenga esta llave puede crear y cambiar tus notas y mandarlas a la papelera. No
            puede borrarlas del todo.
          </p>
        )}
      </fieldset>

      <label className="read-key-field">
        Nombre
        <input
          value={name}
          maxLength={60}
          placeholder={obsidian ? 'Obsidian en el PC' : 'Claude en el portátil'}
          autoComplete="off"
          data-autofocus
          onChange={e => setName(e.target.value)}
        />
      </label>

      <fieldset>
        <legend>{obsidian ? 'Qué notas van a Obsidian' : 'Qué notas puede leer'}</legend>
        <label className="read-key-option">
          <input
            type="radio"
            name="read-key-scope"
            checked={allNotes}
            onChange={() => setAllNotes(true)}
          />
          Todas mis notas
        </label>
        <label className="read-key-option">
          <input
            type="radio"
            name="read-key-scope"
            checked={!allNotes}
            disabled={!folders?.length}
            onChange={() => setAllNotes(false)}
          />
          {folders?.length === 0
            ? 'Solo algunas carpetas (no tienes ninguna)'
            : 'Solo algunas carpetas'}
        </label>
        {!allNotes && (
          <div className="read-key-folders" role="group" aria-label="Carpetas elegidas">
            {folders?.map(folder => (
              <label key={folder.id} className="read-key-option">
                <input
                  type="checkbox"
                  checked={chosen.includes(folder.id)}
                  onChange={e =>
                    setChosen(now =>
                      e.target.checked ? [...now, folder.id] : now.filter(id => id !== folder.id)
                    )
                  }
                />
                <span>{folder.name}</span>
              </label>
            ))}
          </div>
        )}
      </fieldset>

      {!obsidian && (
        <label className="read-key-option">
          <input
            type="checkbox"
            checked={reminders}
            onChange={e => setReminders(e.target.checked)}
          />
          También todos mis recordatorios
        </label>
      )}

      {!obsidian && <LevelOptions value={autonomy} onChange={setAutonomy} />}

      <label className="read-key-field">
        Caduca en
        <select value={days} onChange={e => setDays(Number(e.target.value))}>
          <option value={30}>30 días</option>
          <option value={90}>90 días</option>
          <option value={365}>1 año</option>
        </select>
      </label>

      <div className="read-key-field">
        <label htmlFor="read-key-password">Tu contraseña de Olympus</label>
        <input
          id="read-key-password"
          ref={passwordInput}
          type="password"
          autoComplete="current-password"
          value={password}
          aria-invalid={!!passwordError}
          aria-describedby={passwordError ? 'read-key-password-error' : undefined}
          onChange={e => {
            setPassword(e.target.value);
            setPasswordError('');
          }}
        />
        <FieldError id="read-key-password-error" text={passwordError} />
      </div>

      {error && (
        <p className="read-key-error" role="alert">
          {error}
        </p>
      )}
      <button type="submit" className="btn btn-primary" disabled={!ready || busy}>
        {busy ? 'Creando...' : 'Crear llave'}
      </button>
    </form>
  );
}
