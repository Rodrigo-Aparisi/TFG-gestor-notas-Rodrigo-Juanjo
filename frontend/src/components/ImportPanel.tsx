import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useFolders } from '../contexts/FoldersContext';
import { readImportFile } from '../import';
import { Progress, sendNotes, Sent } from '../import/send';
import { ImportFileError, ImportSource, LeftOut, ReadFile } from '../import/types';
import { imports, PastImport } from '../services/imports';
import { isSessionClosedError } from '../services/tokenStore';
import { confirmDialog } from '../utils/confirmDialog';
import { getErrorCode, getRequestErrorMessage } from '../utils/errorMessages';

const APPS: Record<ImportSource, string> = {
  keep: 'Google Keep',
  notion: 'Notion',
  evernote: 'Evernote',
};
/** Con más, la lista de lo que se queda fuera empieza cerrada. */
const SHORT_LIST = 20;

const count = (n: number, one: string, many: string) =>
  `${n.toLocaleString('es-ES')} ${n === 1 ? one : many}`;
const notesText = (n: number) => count(n, 'nota', 'notas');
const imagesText = (n: number) => count(n, 'imagen', 'imágenes');
const listed = (pieces: string[]) =>
  pieces.length > 1 ? `${pieces.slice(0, -1).join(', ')} y ${pieces.at(-1)}` : pieces.join('');
const day = (date: Date) => date.toLocaleDateString('es-ES', { day: 'numeric', month: 'short' });

type Missing = LeftOut & { note?: string };
type Stage =
  | { at: 'choose'; reading?: boolean; error?: string }
  | { at: 'summary'; file: ReadFile }
  | { at: 'sending'; file: ReadFile; progress: Progress }
  | { at: 'stopped'; file: ReadFile; error: string; over: boolean }
  | { at: 'done'; file: ReadFile; sent: Sent };

const chosen = (file: ReadFile, withTrash: boolean) =>
  file.notes.filter(({ trashed }) => withTrash || !trashed);

const totals = (file: ReadFile, withTrash: boolean) => {
  const parts = chosen(file, withTrash).flatMap(note => note.parts);
  return { notes: parts.length, images: parts.reduce((sum, { images }) => sum + images.length, 0) };
};

const missingFrom = (file: ReadFile, withTrash: boolean, sent?: Sent): Missing[] => [
  ...file.leftOut,
  ...chosen(file, withTrash).flatMap(({ name, leftOut }) =>
    leftOut.map(one => ({ ...one, note: name }))
  ),
  ...file.notes
    .filter(({ trashed }) => trashed && !withTrash)
    .map(({ name }) => ({ name, reason: 'estaba en la papelera' })),
  ...(sent?.leftOut ?? []),
];

function Summary({ file, withTrash }: { file: ReadFile; withTrash: boolean }) {
  const { notes, images } = totals(file, withTrash);
  const going = chosen(file, withTrash);
  const labels = new Set(going.flatMap(note => note.labels)).size;
  return (
    <>
      <p role="status">
        {APPS[file.source]}:{' '}
        {listed([
          notesText(notes),
          ...(images ? [imagesText(images)] : []),
          ...(labels ? [count(labels, 'etiqueta', 'etiquetas')] : []),
        ])}
        .
      </p>
      <p className="notes-import-text">
        Entran en una carpeta nueva, con sus fechas. Las que ya trajiste antes no se repiten.
        {labels > 0 && ' Las etiquetas van escritas al final de cada nota.'}
        {file.source === 'keep' &&
          ' Las archivadas entran como las demás. Los colores de Keep no se traen.'}
        {notes > going.length &&
          ' Lo que no cabe en una sola nota va en varias numeradas, como «(1 de 2)».'}
      </p>
    </>
  );
}

function MissingList({ items }: { items: Missing[] }) {
  if (!items.length) return null;
  return (
    <details className="notes-import-missing" open={items.length <= SHORT_LIST}>
      <summary>Se queda fuera: {count(items.length, 'cosa', 'cosas')}</summary>
      <ul tabIndex={0} aria-label="Lo que se queda fuera">
        {items.map(({ name, note, reason }, i) => (
          <li key={i}>
            <b>{name}</b>
            {note && `, de «${note}»`}: {reason}
          </li>
        ))}
      </ul>
    </details>
  );
}

function Outcome({ sent }: { sent: Sent }) {
  const { notes, fresh, already, images, folderId } = sent;
  return (
    <>
      <p role="status">
        {fresh > 0
          ? `Listo: ${listed([notesText(notes), ...(images ? [imagesText(images)] : [])])}.`
          : 'No hay notas nuevas: ya las habías traído.'}
        {fresh === 0 && images > 0 && ` Tienen puestas sus imágenes (${images}).`}
        {fresh > 0 &&
          already > 0 &&
          ` ${already === 1 ? 'Otra ya estaba' : `Otras ${already} ya estaban`} en Olympus y no se ha tocado nada en ellas.`}
      </p>
      {notes > 0 && (
        <p>
          <Link className="btn" to={`/notes?group=${folderId}`}>
            Ver las notas
          </Link>
        </p>
      )}
    </>
  );
}

function PastImports({ busy, turn }: { busy: boolean; turn: number }) {
  const { fetchGroups } = useFolders();
  const [past, setPast] = useState<PastImport[]>([]);
  const [undoing, setUndoing] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const live = useRef(true);
  const load = useCallback(async () => {
    try {
      const found = await imports.list();
      if (live.current) setPast(found);
    } catch (e) {
      if (live.current && !isSessionClosedError(e))
        setError(getRequestErrorMessage(e, 'No se ha podido mirar lo que ya trajiste.'));
    }
  }, []);
  useEffect(() => {
    live.current = true;
    void load();
    return () => {
      live.current = false;
    };
  }, [load, turn]);

  const undo = async ({ id, folder, notes }: PastImport) => {
    const sure = await confirmDialog({
      title: 'Deshacer la importación',
      message:
        `${notes === 1 ? 'La nota' : `Las ${notes} notas`} de «${folder ?? 'esta importación'}» ` +
        'se mueven a la papelera. Las que hayas cambiado, movido o compartido se quedan.',
      confirmText: 'Mover a la papelera',
      danger: true,
    });
    if (!sure || !live.current) return;
    setUndoing(true);
    setMessage('');
    setError('');
    try {
      const { trashed, kept } = await imports.undo(id);
      if (!live.current) return;
      setMessage(
        `${notesText(trashed)} ${trashed === 1 ? 'está' : 'están'} en la papelera.` +
          (kept
            ? ` ${notesText(kept)} ${kept === 1 ? 'se queda porque ha' : 'se quedan porque han'} cambiado desde entonces.`
            : '')
      );
      void fetchGroups();
      await load();
    } catch (e) {
      if (live.current && !isSessionClosedError(e))
        setError(getRequestErrorMessage(e, 'No se ha podido deshacer.'));
    } finally {
      if (live.current) setUndoing(false);
    }
  };

  return (
    <>
      {past.length > 0 && (
        <>
          <h4>Lo que ya trajiste</h4>
          <ul className="notes-import-past">
            {past.map(one => (
              <li key={one.id}>
                <div>
                  <b>{one.folder ?? APPS[one.source]}</b>
                  <p>
                    {notesText(one.notes)}, {day(new Date(one.createdAt))}
                  </p>
                </div>
                <button
                  type="button"
                  className="btn"
                  disabled={busy || undoing}
                  onClick={() => void undo(one)}
                >
                  Deshacer
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      {message && <p role="status">{message}</p>}
      {error && (
        <p className="notes-import-error" role="alert">
          {error}
        </p>
      )}
    </>
  );
}

/** Elegir el archivo, ver qué trae, traerlo y deshacerlo. */
export default function ImportPanel() {
  const { fetchGroups } = useFolders();
  const [stage, setStage] = useState<Stage>({ at: 'choose' });
  const [withTrash, setWithTrash] = useState(false);
  const [turn, setTurn] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const sending = useRef<AbortController>();
  // Las que entraron de este archivo antes de cortarse: al terminar también cuentan como nuevas.
  const before = useRef(0);
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
      sending.current?.abort();
    };
  }, []);

  const read = async (picked: File) => {
    setStage({ at: 'choose', reading: true });
    setWithTrash(false);
    before.current = 0;
    try {
      const file = await readImportFile(picked);
      if (live.current) setStage({ at: 'summary', file });
    } catch (e) {
      const error = e instanceof ImportFileError ? e.message : 'No se ha podido leer el archivo.';
      if (live.current) setStage({ at: 'choose', error });
    }
  };

  const send = async (file: ReadFile) => {
    const stop = new AbortController();
    sending.current = stop;
    setStage({ at: 'sending', file, progress: { notes: 0, fresh: 0, images: 0 } });
    let fresh = 0;
    try {
      const sent = await sendNotes(
        {
          ...file,
          notes: chosen(file, withTrash),
          folder: `${APPS[file.source]}, ${day(new Date())}`,
        },
        {
          signal: stop.signal,
          onProgress: progress => {
            fresh = progress.fresh;
            if (live.current && !stop.signal.aborted) setStage({ at: 'sending', file, progress });
          },
        }
      );
      if (live.current)
        setStage({ at: 'done', file, sent: { ...sent, fresh: sent.fresh + before.current } });
    } catch (e) {
      if (!live.current || isSessionClosedError(e)) return;
      before.current += fresh;
      setStage({
        at: 'stopped',
        file,
        error: stop.signal.aborted ? '' : getRequestErrorMessage(e, 'No se ha podido seguir.'),
        over: getErrorCode(e) === 'IMPORT_UNDONE',
      });
    }
    // También si se ha cortado: puede haber entrado una parte.
    void fetchGroups();
    setTurn(n => n + 1);
  };

  const again = () => setStage({ at: 'choose' });
  const file = 'file' in stage ? stage.file : undefined;
  const all = file && totals(file, withTrash);
  const trashed = file?.notes.filter(note => note.trashed).length ?? 0;

  return (
    <div className="notes-import">
      {stage.at === 'choose' && (
        <>
          <ul className="notes-import-steps">
            <li>
              <b>Google Keep:</b> en takeout.google.com pide solo Keep y elige el .zip que te
              manden.
            </li>
            <li>
              <b>Notion:</b> exporta como «Markdown y CSV» y elige el .zip.
            </li>
            <li>
              <b>Evernote:</b> exporta cada libreta en formato ENEX y elige el .enex.
            </li>
          </ul>
          <input
            ref={input}
            type="file"
            hidden
            accept=".zip,.enex"
            onChange={event => {
              const picked = event.target.files?.[0];
              event.target.value = '';
              if (picked) void read(picked);
            }}
          />
          <button
            type="button"
            className="btn-primary"
            disabled={stage.reading}
            onClick={() => input.current?.click()}
          >
            {stage.reading ? 'Leyendo...' : 'Elegir archivo'}
          </button>
          {stage.error && (
            <p className="notes-import-error" role="alert">
              {stage.error}
            </p>
          )}
        </>
      )}

      {stage.at === 'summary' && all && (
        <>
          <Summary file={stage.file} withTrash={withTrash} />
          {trashed > 0 && (
            <label className="notes-import-option">
              <input
                type="checkbox"
                checked={withTrash}
                onChange={event => setWithTrash(event.target.checked)}
              />
              Traer también {trashed === 1 ? 'la nota' : `las ${trashed} notas`} de su papelera
            </label>
          )}
          <MissingList items={missingFrom(stage.file, withTrash)} />
          <div className="notes-import-actions">
            <button
              type="button"
              className="btn-primary"
              disabled={!all.notes}
              onClick={() => void send(stage.file)}
            >
              Traer {notesText(all.notes)}
            </button>
            <button type="button" onClick={again}>
              Elegir otro archivo
            </button>
          </div>
        </>
      )}

      {stage.at === 'sending' && all && (
        <>
          <p id="notes-import-progress">
            {stage.progress.notes.toLocaleString('es-ES')} de {notesText(all.notes)}
            {all.images > 0 &&
              `, ${stage.progress.images.toLocaleString('es-ES')} de ${imagesText(all.images)}`}
          </p>
          <progress
            aria-labelledby="notes-import-progress"
            max={all.notes + all.images}
            value={stage.progress.notes + stage.progress.images}
          />
          <p className="notes-import-text">
            No salgas de esta página hasta que acabe. Si se corta, elige el mismo archivo y sigue
            donde estaba.
          </p>
          <button type="button" onClick={() => sending.current?.abort()}>
            Parar
          </button>
        </>
      )}

      {stage.at === 'stopped' && (
        <>
          {stage.error ? (
            <p className="notes-import-error" role="alert">
              {stage.error}
            </p>
          ) : (
            <p role="status">Parado.</p>
          )}
          {!stage.over && (
            <p className="notes-import-text">
              Lo que ya ha entrado está guardado. Al seguir no se repite nada.
            </p>
          )}
          <div className="notes-import-actions">
            {!stage.over && (
              <button type="button" className="btn-primary" onClick={() => void send(stage.file)}>
                Seguir
              </button>
            )}
            <button type="button" onClick={again}>
              Elegir otro archivo
            </button>
          </div>
        </>
      )}

      {stage.at === 'done' && (
        <>
          <Outcome sent={stage.sent} />
          <MissingList items={missingFrom(stage.file, withTrash, stage.sent)} />
          <button type="button" onClick={again}>
            Traer otro archivo
          </button>
        </>
      )}

      <PastImports busy={stage.at === 'sending'} turn={turn} />
    </div>
  );
}
