import { useEffect, useId, useRef, useState } from 'react';
import { claudeCommand, readAddress, ReadKey, readKeys } from '../services/readKeys';
import { isSessionClosedError } from '../services/tokenStore';
import { confirmDialog } from '../utils/confirmDialog';
import { getErrorStatus, getRequestErrorMessage } from '../utils/errorMessages';
import Dialog from './Dialog';
import { ReadKeyForm } from './ReadKeyForm';
import '../styles/readKeys.css';

const day = (iso: string) =>
  new Date(iso).toLocaleDateString('es-ES', { day: 'numeric', month: 'long', year: 'numeric' });
const moment = (iso: string) =>
  new Date(iso).toLocaleString('es-ES', { dateStyle: 'medium', timeStyle: 'short' });

function scope({ allNotes, folders, reminders }: ReadKey): string {
  const notes = allNotes
    ? 'Todas tus notas'
    : folders.length
      ? `${folders.length === 1 ? 'Carpeta' : 'Carpetas'}: ${folders.map(f => f.name).join(', ')}`
      : 'Ninguna nota: ya no existen sus carpetas';
  return reminders ? `${notes}. También tus recordatorios.` : `${notes}.`;
}

/** Un texto para pegar en otro programa. Si el navegador no deja copiar, queda seleccionado. */
function CopyRow({ label, button, text }: { label: string; button: string; text: string }) {
  const id = useId();
  const field = useRef<HTMLTextAreaElement>(null);
  const [result, setResult] = useState('');
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setResult('Copiado.');
    } catch {
      field.current?.focus();
      field.current?.select();
      setResult('Está seleccionado: cópialo con el teclado o el menú.');
    }
  };
  return (
    <div className="read-key-copy">
      <label htmlFor={id}>{label}</label>
      <textarea
        id={id}
        ref={field}
        readOnly
        rows={Math.min(5, Math.ceil(text.length / 44))}
        value={text}
        spellCheck={false}
        onFocus={e => e.target.select()}
      />
      <button type="button" className="btn" onClick={() => void copy()}>
        {button}
      </button>
      <span role="status">{result}</span>
    </div>
  );
}

/** Llaves de solo lectura: crearlas, ver cuáles hay y quitarlas. */
export function ReadKeys() {
  const [keys, setKeys] = useState<ReadKey[] | null>(null);
  const [creating, setCreating] = useState(false);
  const [fresh, setFresh] = useState<{ key: ReadKey; token: string } | null>(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const live = useRef(true);
  const freshTitle = useRef<HTMLHeadingElement>(null);
  const create = useRef<HTMLButtonElement>(null);

  const load = async () => {
    setError('');
    try {
      const found = await readKeys.list();
      if (live.current) setKeys(found);
    } catch (e) {
      if (live.current && !isSessionClosedError(e))
        setError(getRequestErrorMessage(e, 'No se han podido cargar tus llaves.'));
    }
  };
  useEffect(() => {
    live.current = true;
    void load();
    return () => {
      live.current = false;
    };
  }, []);

  const remove = async (key: ReadKey) => {
    const sure = await confirmDialog({
      title: `¿Quitar la llave «${key.name}»?`,
      message: 'Lo que la use dejará de leer tus notas al momento. No se puede recuperar.',
      confirmText: 'Quitar llave',
      danger: true,
    });
    if (!sure || !live.current) return;
    setMessage('');
    setError('');
    try {
      await readKeys.remove(key.id);
    } catch (e) {
      // Si ya no estaba, el resultado es el que se quería
      if (getErrorStatus(e) !== 404) {
        if (live.current && !isSessionClosedError(e))
          setError(getRequestErrorMessage(e, 'No se ha podido quitar la llave.'));
        return;
      }
    }
    if (!live.current) return;
    setKeys(now => now?.filter(k => k.id !== key.id) ?? null);
    setFresh(now => (now?.key.id === key.id ? null : now));
    setMessage(`Llave «${key.name}» quitada.`);
    create.current?.focus();
  };

  return (
    <>
      <h3>Conectar un asistente</h3>
      <p className="read-keys-text">
        Con una llave, un asistente como Claude puede buscar y leer tus notas. No puede cambiarlas
        ni borrarlas, y no ve la papelera, las imágenes ni lo que otros comparten contigo.
      </p>

      {fresh && (
        <div className="read-key-fresh">
          <h4 ref={freshTitle} tabIndex={-1}>
            Llave «{fresh.key.name}» creada
          </h4>
          <p>
            Cópiala ahora: no se puede volver a ver. Quien la tenga puede leer lo que has elegido.
          </p>
          <CopyRow
            label="Para Claude Code, pega esto en un terminal"
            button="Copiar la orden"
            text={claudeCommand(fresh.token)}
          />
          <CopyRow
            label={`Para otro programa, la llave sola. La dirección es ${readAddress()}`}
            button="Copiar la llave"
            text={fresh.token}
          />
          <button
            type="button"
            className="btn"
            onClick={() => {
              setFresh(null);
              create.current?.focus();
            }}
          >
            Ya la he guardado
          </button>
        </div>
      )}

      {keys && keys.length > 0 && (
        <ul className="read-keys-list">
          {keys.map(key => (
            <li key={key.id}>
              <div>
                <strong>{key.name}</strong>
                <p>{scope(key)}</p>
                <p className={key.expired ? 'read-key-expired' : undefined}>
                  {key.expired ? 'Caducó' : 'Caduca'} el {day(key.expiresAt)}.{' '}
                  {key.lastUsedAt ? `Último uso: ${moment(key.lastUsedAt)}.` : 'Sin usar.'}
                </p>
              </div>
              <button
                type="button"
                className="btn"
                aria-label={`Quitar la llave ${key.name}`}
                onClick={() => void remove(key)}
              >
                Quitar
              </button>
            </li>
          ))}
        </ul>
      )}

      <button
        type="button"
        ref={create}
        className="btn"
        onClick={() => {
          setMessage('');
          setCreating(true);
        }}
      >
        Crear una llave
      </button>
      <p className="read-keys-status" role="status">
        {message}
      </p>
      {error && (
        <p className="read-key-error" role="alert">
          {error}{' '}
          {!keys && (
            <button type="button" className="btn" onClick={() => void load()}>
              Reintentar
            </button>
          )}
        </p>
      )}

      {creating && (
        <Dialog
          title="Crear una llave"
          onClose={() => setCreating(false)}
          returnFocus={() => freshTitle.current ?? create.current}
          preferReturn
        >
          <ReadKeyForm
            onCreated={created => {
              setFresh(created);
              setKeys(now => [created.key, ...(now ?? [])]);
              setCreating(false);
            }}
          />
        </Dialog>
      )}
    </>
  );
}
