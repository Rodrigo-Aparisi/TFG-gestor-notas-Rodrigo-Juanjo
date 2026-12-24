import React, { useEffect, useState, useSyncExternalStore } from 'react';
import { DraftNote, draftStore } from '../../services/draftStore';
import { NoteDrafts } from '../../hooks/useNoteDrafts';
import { FaMobileAlt } from 'react-icons/fa';
import { useUpload } from '../Phone/uploads';

const SAVED_NOTICE_MS = 2000;

export default function SaveStatus<T extends DraftNote>({
  note,
  drafts,
}: {
  note: T;
  drafts: NoteDrafts<T>;
}) {
  const key = drafts.keyOf(note.id);
  const epoch = draftStore.epoch();
  useEffect(() => draftStore.mountCard(key), [key, epoch]);
  const [showOther, setShowOther] = useState(false);
  const state = drafts.state(note.id);
  const other = drafts.other(note.id);
  // La hora la guarda el borrador y no la tarjeta: al reordenar, la tarjeta se monta de nuevo.
  const savedAt = draftStore.savedAt(key);
  const [expired, setExpired] = useState(() =>
    savedAt !== undefined && performance.now() - savedAt >= SAVED_NOTICE_MS ? savedAt : undefined
  );
  useEffect(() => {
    if (savedAt === undefined) return;
    const left = Math.max(0, savedAt + SAVED_NOTICE_MS - performance.now());
    const timer = setTimeout(() => setExpired(savedAt), left);
    return () => clearTimeout(timer);
  }, [savedAt]);
  // Una nota nueva se llama igual en la cola, sin la marca de que aún no existe.
  const upload = useUpload(key.startsWith('notes:') ? note.id.replace(/^new:/, '') : undefined);
  const stored = state === 'saved' || state === 'idle' || !state;
  return (
    <div
      className="save-status"
      aria-live="polite"
      aria-atomic="true"
      onClick={e => e.stopPropagation()}
    >
      {state === 'saving' && <p className="saving-indicator">Guardando...</p>}
      {stored && upload === 'waiting' && (
        <p className="saving-indicator saved-here">
          <FaMobileAlt aria-hidden="true" />
          <b>Guardado</b>
          <span> en este dispositivo</span>
        </p>
      )}
      {stored && upload === 'uploading' && <p className="saving-indicator">Subiendo...</p>}
      {stored && upload === 'rejected' && <p role="alert">Guardado aquí, pero no se ha subido</p>}
      {state === 'saved' && !upload && savedAt !== expired && (
        <p className="saving-indicator">Guardado</p>
      )}
      {(state === 'error' || state === 'conflict') && <p role="alert">{drafts.message(note.id)}</p>}
      {state === 'error' && (
        <button type="button" onClick={() => void drafts.retry(note)}>
          Reintentar
        </button>
      )}
      {state === 'conflict' && (
        <>
          <button type="button" onClick={() => void drafts.useMine(note)}>
            Usar la mía
          </button>
          <button type="button" onClick={() => setShowOther(true)}>
            Ver la otra
          </button>
          {showOther && other && (
            <div>
              <p>{other.title}</p>
              <pre>{other.content}</pre>
              <button type="button" onClick={() => drafts.takeOther(note)}>
                Quedarme con la otra
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

export function PendingDrafts() {
  useSyncExternalStore(draftStore.subscribe, draftStore.snapshot);
  const entries = draftStore
    .pending()
    .filter(
      entry => !entry.closing && entry.state !== 'saving' && !draftStore.isCardMounted(entry.key)
    );
  if (!entries.length) return null;
  return (
    <details className="pending-drafts">
      <summary>Texto sin guardar</summary>
      <p>Si la nota ya no aparece, puedes copiar aquí tu texto antes de descartarlo.</p>
      {entries.map(entry => (
        <section key={entry.key}>
          <input
            aria-label="Título del borrador"
            readOnly
            placeholder="Sin título"
            value={entry.fields.title ?? entry.base.title}
          />
          <textarea
            aria-label="Contenido del borrador"
            readOnly
            value={entry.fields.content ?? entry.base.content ?? ''}
          />
          {entry.state === 'error' && entry.again && (
            <button type="button" onClick={() => void entry.again?.()}>
              Reintentar
            </button>
          )}
          <button type="button" onClick={() => draftStore.discard(entry.key)}>
            Descartar borrador
          </button>
        </section>
      ))}
    </details>
  );
}
