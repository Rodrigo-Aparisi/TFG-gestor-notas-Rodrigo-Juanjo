import { useEffect, useRef, useState } from 'react';
import { Passkey, passkeys } from '../services/passkeys';
import { canUsePasskeys } from '../services/passkeySupport';
import { deviceName } from '../services/push';
import { isSessionClosedError } from '../services/tokenStore';
import { getErrorStatus, getRequestErrorMessage } from '../utils/errorMessages';
import Dialog from './Dialog';
import { PasskeyForm } from './PasskeyForm';
import '../styles/readKeys.css';

const day = (iso: string) =>
  new Date(iso).toLocaleDateString('es-ES', { day: 'numeric', month: 'long', year: 'numeric' });
const moment = (iso: string) =>
  new Date(iso).toLocaleString('es-ES', { dateStyle: 'medium', timeStyle: 'short' });

type Task = { kind: 'add' } | { kind: 'rename' | 'remove'; passkey: Passkey };

/** Las passkeys de la cuenta. Si el servidor no las tiene encendidas, no pinta nada. */
export function Passkeys({ onCount }: { onCount: (count: number) => void }) {
  const [list, setList] = useState<Passkey[]>();
  const [task, setTask] = useState<Task | null>(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const live = useRef(true);
  const title = useRef<HTMLHeadingElement>(null);
  const add = useRef<HTMLButtonElement>(null);

  const load = async () => {
    setError('');
    try {
      const found = await passkeys.list();
      if (live.current) setList(found);
    } catch (e) {
      const status = getErrorStatus(e);
      // Sin respuesta tampoco se sabe si están encendidas
      if (!live.current || !status || status === 404 || isSessionClosedError(e)) return;
      setError(getRequestErrorMessage(e, 'No se han podido cargar tus passkeys.'));
    }
  };
  useEffect(() => {
    live.current = true;
    void load();
    return () => {
      live.current = false;
    };
  }, []);
  useEffect(() => {
    if (list) onCount(list.length);
  }, [list, onCount]);

  const open = (next: Task) => {
    setMessage('');
    setTask(next);
  };
  const finish = (text: string, change: (now: Passkey[]) => Passkey[]) => {
    if (!live.current) return;
    setList(now => change(now ?? []));
    setMessage(text);
    // Si mientras tanto se ha abierto otro diálogo, ese se queda
    setTask(now => (now === task ? null : now));
  };

  if (!list && !error) return null;
  return (
    <div id="cuenta-acceso" className="account-section">
      <h3 ref={title} tabIndex={-1}>
        Acceso
      </h3>
      <p className="read-keys-text">
        Con una passkey entras con la huella, la cara o el PIN de tu dispositivo, sin escribir la
        contraseña. La contraseña sigue sirviendo. Si la cambias, se quitan todas las passkeys.
      </p>

      {list && list.length > 0 && (
        <ul className="read-keys-list">
          {list.map(passkey => (
            <li key={passkey.id}>
              <div>
                <strong>{passkey.name}</strong>
                <p>
                  Creada el {day(passkey.createdAt)}.{' '}
                  {passkey.lastUsedAt ? `Último uso: ${moment(passkey.lastUsedAt)}.` : 'Sin usar.'}
                </p>
              </div>
              <div className="passkey-actions">
                <button
                  type="button"
                  className="btn"
                  aria-label={`Cambiar el nombre de ${passkey.name}`}
                  onClick={() => open({ kind: 'rename', passkey })}
                >
                  Cambiar nombre
                </button>
                <button
                  type="button"
                  className="btn"
                  aria-label={`Quitar la passkey ${passkey.name}`}
                  onClick={() => open({ kind: 'remove', passkey })}
                >
                  Quitar
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {list && canUsePasskeys() && (
        <button type="button" ref={add} className="btn" onClick={() => open({ kind: 'add' })}>
          Añadir una passkey
        </button>
      )}
      <p className="read-keys-status" role="status">
        {message}
      </p>
      {error && (
        <p className="read-key-error" role="alert">
          {error}{' '}
          <button type="button" className="btn" onClick={() => void load()}>
            Reintentar
          </button>
        </p>
      )}

      {task?.kind === 'add' && (
        <Dialog
          title="Añadir una passkey"
          onClose={() => setTask(null)}
          returnFocus={() => add.current}
        >
          <PasskeyForm
            text="Tu dispositivo te pedirá la huella, la cara o el PIN. Te avisaremos por correo de que se ha añadido."
            initialName={deviceName()}
            withPassword
            action="Añadir passkey"
            failure="No se ha podido crear la passkey en este navegador."
            onSubmit={async (name, password, signal, code) => {
              const added = await passkeys.add(name, password, signal, code);
              if (added) finish(`Passkey «${added.name}» añadida.`, now => [added, ...now]);
              return !!added;
            }}
          />
        </Dialog>
      )}
      {task?.kind === 'rename' && (
        <Dialog title="Cambiar el nombre" onClose={() => setTask(null)}>
          <PasskeyForm
            initialName={task.passkey.name}
            action="Guardar"
            failure="No se ha podido cambiar el nombre."
            onSubmit={async name => {
              const saved = await passkeys.rename(task.passkey.id, name);
              finish('Nombre cambiado.', now => now.map(p => (p.id === saved.id ? saved : p)));
              return true;
            }}
          />
        </Dialog>
      )}
      {task?.kind === 'remove' && (
        <Dialog
          title={`¿Quitar la passkey «${task.passkey.name}»?`}
          onClose={() => setTask(null)}
          returnFocus={() => add.current ?? title.current}
        >
          <PasskeyForm
            text="Dejará de abrir tu cuenta al momento. Bórrala también de tu dispositivo o de tu gestor de contraseñas."
            withPassword
            danger
            action="Quitar passkey"
            failure="No se ha podido quitar la passkey."
            onSubmit={async (_, password) => {
              const { id, name } = task.passkey;
              try {
                await passkeys.remove(id, password);
              } catch (e) {
                // Si ya no estaba, el resultado es el que se quería
                if (getErrorStatus(e) !== 404) throw e;
              }
              finish(`Passkey «${name}» quitada.`, now => now.filter(p => p.id !== id));
              return true;
            }}
          />
        </Dialog>
      )}
    </div>
  );
}
