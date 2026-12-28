import { useEffect, useId, useRef, useState } from 'react';
import {
  claudeCommand,
  LEVELS,
  OBSIDIAN_PROGRAM,
  obsidianCommand,
  readAddress,
  ReadKey,
  readKeys,
} from '../services/readKeys';
import { isSessionClosedError } from '../services/tokenStore';
import { confirmDialog } from '../utils/confirmDialog';
import { getErrorStatus, getRequestErrorMessage } from '../utils/errorMessages';
import Dialog from './Dialog';
import { KeyLevelDialog } from './KeyLevel';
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

const levelOf = (key: ReadKey) =>
  (LEVELS.find(level => level.id === key.autonomy) ?? LEVELS[0]).name.toLowerCase();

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

/** Lo que hay que hacer con una llave de Obsidian mientras todavía se puede copiar. */
const ObsidianSteps = ({ token }: { token: string }) => (
  <ol className="read-key-steps">
    <li>
      <a className="btn" href={`/${OBSIDIAN_PROGRAM}`} download>
        Descargar el programa
      </a>
      <p>Necesita Node 22 o posterior. Abre un terminal en la carpeta donde lo guardes.</p>
    </li>
    <li>
      <CopyRow
        label="Prepara una carpeta nueva, solo para Olympus. Te pedirá la dirección y la llave"
        button="Copiar la orden"
        text={obsidianCommand('preparar')}
      />
      <CopyRow label="La dirección" button="Copiar la dirección" text={window.location.origin} />
      <CopyRow label="La llave" button="Copiar la llave" text={token} />
    </li>
    <li>
      <CopyRow
        label="Mira qué haría, sin cambiar nada"
        button="Copiar la prueba"
        text={obsidianCommand('sincronizar --simular')}
      />
      <CopyRow
        label="Déjalo en marcha, con una pasada cada minuto"
        button="Copiar la sincronización"
        text={obsidianCommand('sincronizar --cada 60')}
      />
    </li>
    <li>En Obsidian, elige «Abrir carpeta como bóveda» y abre esa carpeta.</li>
  </ol>
);

/** Llaves para otros programas: crearlas, ver cuáles hay y quitarlas. */
export function ReadKeys() {
  const [keys, setKeys] = useState<ReadKey[] | null>(null);
  const [creating, setCreating] = useState(false);
  const [fresh, setFresh] = useState<{ key: ReadKey; token: string } | null>(null);
  const [leveling, setLeveling] = useState<ReadKey | null>(null);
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
      message:
        key.purpose === 'obsidian'
          ? 'La bóveda dejará de sincronizarse al momento. Sus archivos y tus notas se quedan como están. No se puede recuperar la llave.'
          : 'Lo que la use dejará de leer tus notas al momento, y lo que tenga propuesto sin aceptar se pierde. No se puede recuperar.',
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
      <h3>Conectar otros programas</h3>
      <p className="read-keys-text">
        <strong>Un asistente</strong>, como Claude, puede buscar y leer tus notas. Si le das
        permiso, también te propone notas, cambios y recordatorios. No borra nada, y no ve la
        papelera, las imágenes ni lo que otros comparten contigo.
      </p>
      <p className="read-keys-text">
        <strong>Obsidian</strong> trabaja con tus notas como archivos de una carpeta: lo que
        escribas en un sitio llega al otro. No lleva recordatorios ni lo que otros comparten
        contigo.{' '}
        <a href={`/${OBSIDIAN_PROGRAM}`} download>
          Descargar el programa
        </a>
      </p>

      {fresh && (
        <div className="read-key-fresh">
          <h4 ref={freshTitle} tabIndex={-1}>
            Llave «{fresh.key.name}» creada
          </h4>
          <p>
            Cópiala ahora: no se puede volver a ver. Quien la tenga puede{' '}
            {fresh.key.purpose === 'obsidian' ? 'leer y cambiar' : 'leer'} lo que has elegido
            {['apunta', 'escribe'].includes(fresh.key.autonomy) && ' y escribir sin preguntarte'}.
          </p>
          {fresh.key.purpose === 'obsidian' ? (
            <ObsidianSteps token={fresh.token} />
          ) : (
            <>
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
            </>
          )}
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
                <p>
                  {key.purpose === 'obsidian'
                    ? 'Para Obsidian: lee y cambia.'
                    : `Para un asistente: ${levelOf(key)}.`}{' '}
                  {scope(key)}
                </p>
                <p className={key.expired ? 'read-key-expired' : undefined}>
                  {key.expired ? 'Caducó' : 'Caduca'} el {day(key.expiresAt)}.{' '}
                  {key.lastUsedAt ? `Último uso: ${moment(key.lastUsedAt)}.` : 'Sin usar.'}
                </p>
              </div>
              {key.purpose === 'asistente' && !key.expired && (
                <button
                  type="button"
                  className="btn"
                  aria-label={`Cambiar el nivel de ${key.name}`}
                  onClick={() => {
                    setMessage('');
                    setLeveling(key);
                  }}
                >
                  Nivel
                </button>
              )}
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

      {leveling && (
        <KeyLevelDialog
          keyNow={leveling}
          onClose={() => setLeveling(null)}
          onChanged={changed => {
            setKeys(now => now?.map(k => (k.id === changed.id ? changed : k)) ?? null);
            setLeveling(null);
            setMessage(`Llave «${changed.name}»: ${levelOf(changed)}.`);
          }}
        />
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
