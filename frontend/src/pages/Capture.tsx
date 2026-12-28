import { ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FaCheck, FaCompressAlt, FaInbox, FaMobileAlt } from 'react-icons/fa';
import { useLocation, useNavigate } from 'react-router-dom';
import Dialog from '../components/Dialog';
import { JoinSheet, Preview } from '../components/Inbox/InboxActions';
import { choosableFolders } from '../utils/folders';
import SaveStatus from '../components/Notes/SaveStatus';
import { useAuth } from '../contexts/AuthContext';
import { useFolders } from '../contexts/FoldersContext';
import { useAutosave } from '../hooks/useAutosave';
import { InboxActions, useInbox } from '../hooks/useInbox';
import { NoteDrafts } from '../hooks/useNoteDrafts';
import { useNotes } from '../hooks/useNotes';
import { useLocked, useOffline } from '../hooks/usePhone';
import { compose, PhotoError } from '../services/capture';
import type { CloseNote } from '../services/draftStore';
import { installed, phone } from '../services/offline/phone';
import { passing, Shared, shared } from '../services/shared';
import type { Group, Note } from '../types';
import { blankNote } from '../utils/blankNote';
import { getFriendlyErrorMessage } from '../utils/errorMessages';
import '../styles/inbox.css';

const INBOX = '/notes?group=inbox';

/** Lo que otra app comparte con Olympus: ya está guardado, y aquí se puede ordenar o dejar. */
export default function Capture() {
  const params = new URLSearchParams(useLocation().search);
  const id = params.has('lost') ? null : params.get('id');
  return (
    <div className="capture-page">
      {id ? (
        <Arrival key={id} id={id} />
      ) : (
        <Status title="No ha llegado">Vuelve a compartirlo desde la otra app.</Status>
      )}
    </div>
  );
}

function Status({
  icon,
  title,
  children,
}: {
  icon?: ReactNode;
  title: string;
  children?: ReactNode;
}) {
  return (
    <div role="status">
      <h1 className="capture-status">
        {icon && <span aria-hidden="true">{icon}</span>}
        {title}
      </h1>
      {children && <p className="capture-text">{children}</p>}
    </div>
  );
}

type Stage = 'reading' | 'asking' | 'saving' | 'waiting' | 'saved' | 'failed' | 'lost';

function Arrival({ id }: { id: string }) {
  const account = useAuth().user?.id ?? '';
  const navigate = useNavigate();
  const offline = useOffline();
  const locked = useLocked();
  const { groups, handleAddNoteToGroup, handleRemoveNoteFromGroup } = useFolders();
  const {
    notes,
    drafts,
    closing,
    showSaved,
    isFetching,
    loadError,
    loadNotes,
    handleDeleteNote,
    setImages,
    removeImage,
  } = useNotes();
  const [stage, setStage] = useState<Stage>('reading');
  const [record, setRecord] = useState<Shared>();
  const [saved, setSaved] = useState<Note[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const alive = useRef(true);
  const reload = useRef(loadNotes);
  reload.current = loadNotes;

  const save = useCallback(async () => {
    setStage('saving');
    try {
      const made = await shared.save(id, account);
      if (!alive.current) return;
      if (made && !made.length) return setStage('lost');
      setSaved(made ?? []);
      setStage('saved');
      if (made && phone.state().mode !== 'on') void reload.current();
    } catch (failure) {
      if (!alive.current) return;
      setError(
        failure instanceof PhotoError
          ? `${failure.message}. Sigue en tu galería.`
          : getFriendlyErrorMessage(failure, 'No se ha podido guardar')
      );
      setStage(passing(failure) ? 'waiting' : 'failed');
    }
  }, [id, account]);

  useEffect(() => {
    alive.current = true;
    void (async () => {
      const found = await shared.read(id, account).catch(() => undefined);
      if (!alive.current) return;
      setRecord(found);
      // Sin la app instalada pudo mandarlo otra web: no entra en la bandeja sin un sí.
      if (found && !found.accepted && !installed()) setStage('asking');
      else await save();
    })();
    return () => {
      alive.current = false;
    };
  }, [id, account, save]);

  useEffect(() => {
    if (stage !== 'waiting') return;
    const again = () => void save();
    window.addEventListener('online', again);
    return () => window.removeEventListener('online', again);
  }, [stage, save]);

  const listed = notes.find(note => note.id === id);
  const note = listed ?? saved[0];
  const inbox = useInbox({
    notes: listed || !note ? notes : [note, ...notes],
    groups,
    drafts,
    showSaved,
    loadNotes,
    setImages,
    removeImage,
    handleAddNoteToGroup,
    handleRemoveNoteFromGroup,
    handleDeleteNote,
  });

  // Al volver aquí con «atrás», lo que ya se ordenó no se ordena otra vez.
  const settled = listed ? !listed.inbox : !saved.length && !isFetching && !loadError;
  const leave = stage === 'saved' && !busy && settled;
  const goToInbox = useCallback(() => navigate(INBOX, { replace: true }), [navigate]);
  useEffect(() => {
    if (leave) goToInbox();
  }, [leave, goToInbox]);

  const preview = useMemo(() => {
    if (!record) return null;
    const files = Array.from({ length: record.photos }, () => new Blob());
    return { ...blankNote(id), ...compose({ ...record, files }, new Date(record.at)) };
  }, [id, record]);
  const discard = async () => {
    await shared.drop(id).catch(() => undefined);
    goToInbox();
  };

  const seeInbox = (
    <button type="button" className="capture-main" onClick={goToInbox}>
      <FaInbox aria-hidden />
      Ver la bandeja
    </button>
  );
  const waiting = record && preview && (
    <>
      <Preview note={preview} />
      {record.photos > 0 && (
        <p className="capture-text">{record.photos === 1 ? '1 foto' : `${record.photos} fotos`}</p>
      )}
    </>
  );
  const here = (
    <Status icon={<FaMobileAlt />} title="Guardado en este dispositivo">
      Subirá solo {locked ? 'cuando el iPhone deje usar tu sesión' : 'al volver la conexión'}. Ya
      puedes volver a lo que hacías.
    </Status>
  );

  if (stage === 'lost')
    return (
      <>
        <Status title="No ha llegado">Vuelve a compartirlo desde la otra app.</Status>
        {seeInbox}
      </>
    );
  if (stage === 'asking')
    return (
      <>
        <Status title="¿Guardar esto en la bandeja?" />
        {waiting}
        <button
          type="button"
          className="capture-main"
          onClick={() => void shared.accept(id).then(save, save)}
        >
          Guardar
        </button>
        <button type="button" className="capture-other" onClick={() => void discard()}>
          Tirar
        </button>
      </>
    );
  if (stage === 'waiting')
    return (
      <>
        {here}
        {waiting}
        {seeInbox}
        <button type="button" className="capture-other" onClick={() => void save()}>
          Reintentar
        </button>
      </>
    );
  if (stage === 'failed')
    return (
      <>
        <Status title="No se ha guardado">{error}</Status>
        {waiting}
        <button type="button" className="capture-main" onClick={() => void save()}>
          Reintentar
        </button>
        <button type="button" className="capture-other" onClick={() => void discard()}>
          Tirar
        </button>
      </>
    );
  if (stage !== 'saved')
    return (
      <>
        <Status title="Guardando..." />
        {waiting}
      </>
    );
  return (
    <>
      {offline && phone.state().mode === 'on' ? (
        here
      ) : (
        <Status icon={<FaCheck />} title="Guardado en la bandeja">
          Ya puedes volver a lo que hacías.
        </Status>
      )}
      {saved.length > 1 ? (
        <>
          <p className="capture-text">
            Era mucho para una sola nota: se ha guardado en {saved.length}.
          </p>
          {seeInbox}
        </>
      ) : note ? (
        <Sort
          note={note}
          notes={notes}
          groups={groups}
          drafts={drafts}
          closing={closing}
          inbox={inbox}
          canJoin={!!listed}
          busy={busy}
          onBusy={setBusy}
          onDone={goToInbox}
        >
          {seeInbox}
        </Sort>
      ) : (
        seeInbox
      )}
    </>
  );
}

/** Añadir una línea y, si se quiere, dejarlo ya en su sitio. */
function Sort({
  note,
  notes,
  groups,
  drafts,
  closing,
  inbox,
  canJoin,
  busy,
  onBusy,
  onDone,
  children,
}: {
  note: Note;
  notes: Note[];
  groups: Group[];
  drafts: NoteDrafts<Note>;
  closing: CloseNote;
  inbox: InboxActions;
  /** La lista de notas ya ha llegado: hay con qué juntarla. */
  canJoin: boolean;
  busy: boolean;
  onBusy: (busy: boolean) => void;
  onDone: () => void;
  children: ReactNode;
}) {
  const { save, change } = useAutosave(note, drafts, closing);
  // Lo recibido no cambia mientras se escribe debajo.
  const [base] = useState(() => drafts.valueOf(note, 'content'));
  const [line, setLine] = useState('');
  const [joining, setJoining] = useState(false);
  const own = useMemo(() => choosableFolders(groups), [groups]);

  const run = async (work: () => Promise<boolean>) => {
    setJoining(false);
    onBusy(true);
    // Primero la línea: si no se guarda, la captura no se mueve y el fallo queda a la vista.
    await save();
    const stuck = ['error', 'conflict'].includes(drafts.state(note.id));
    if (!stuck && (await work())) onDone();
    else onBusy(false);
  };

  return (
    <>
      <Preview note={note} />
      <input
        className="capture-line"
        aria-label="Añade una línea"
        placeholder="Añade una línea, si quieres"
        autoComplete="off"
        enterKeyHint="done"
        value={line}
        disabled={busy}
        onChange={event => {
          setLine(event.target.value);
          change('content', [base, event.target.value].filter(Boolean).join('\n'));
        }}
        onBlur={() => void save()}
        onKeyDown={event => {
          if (event.key === 'Enter' && !event.nativeEvent.isComposing) event.currentTarget.blur();
        }}
      />
      <SaveStatus note={note} drafts={drafts} />
      <h2 className="capture-label">O déjalo ya en su sitio</h2>
      <div className="capture-places">
        {own.map(folder => (
          <button
            key={folder.id}
            type="button"
            disabled={busy}
            onClick={() => void run(() => inbox.file(note.id, folder))}
          >
            <span className="nav-dot" style={{ backgroundColor: folder.color }} />
            {folder.name}
          </button>
        ))}
        <button type="button" disabled={busy || !canJoin} onClick={() => setJoining(true)}>
          <FaCompressAlt aria-hidden />
          Juntar
        </button>
      </div>
      {children}
      <button
        type="button"
        className="capture-other"
        disabled={busy}
        onClick={() => void run(() => inbox.discard(note.id))}
      >
        Tirar
      </button>
      {joining && (
        <Dialog sheet title="¿Con qué nota?" onClose={() => setJoining(false)}>
          <Preview note={note} />
          <JoinSheet
            note={note}
            notes={notes}
            folderOf={id => own.find(group => group.noteIds.includes(id))?.name ?? 'Sin carpeta'}
            onPick={id => void run(() => inbox.join(note.id, id))}
          />
        </Dialog>
      )}
    </>
  );
}
