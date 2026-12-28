import { useEffect, useMemo, useRef, useState } from 'react';
import { Navigate, useLocation, useNavigate, useParams } from 'react-router-dom';
import { DayHeading } from '../components/Day/DayHeading';
import { DayAround, DayReminders, JotBar, LeftOver } from '../components/Day/DayParts';
import { DayTasks } from '../components/Day/DayTasks';
import { NoteEditor, type EditorPage } from '../components/Notes/NoteEditor';
import { NoteMentions } from '../components/Notes/NoteMentions';
import ShareNote from '../components/Notes/ShareNote';
import { ClashView } from '../components/Phone/ClashView';
import { AddTemplate } from '../components/Templates/StartSheet';
import { isClash } from '../components/Phone/uploads';
import { atTime, dayOf, isDay, longDay, timeOf } from '../components/Reminders/reminderDates';
import { useAuth } from '../contexts/AuthContext';
import { useFolders } from '../contexts/FoldersContext';
import { useTemplates } from '../contexts/TemplatesContext';
import type { NoteDrafts } from '../hooks/useNoteDrafts';
import { useNotes } from '../hooks/useNotes';
import { useOpenOwnNote } from '../hooks/useOpenNote';
import { usePhone } from '../hooks/usePhone';
import { draftStore, isNewNoteId } from '../services/draftStore';
import { newNote } from '../services/newNote';
import { phone } from '../services/offline/phone';
import type { Note, NoteTemplate } from '../types';
import { blankNote } from '../utils/blankNote';
import { diaryNoteId, noteOfDay, writtenBefore } from '../utils/diary';
import { diaryTemplate, fillTemplate } from '../utils/templates';
import '../styles/reminderEditor.css';
import '../styles/day.css';

/**
 * Qué día es hoy. Solo cambia al volver a la página o al moverse por ella: a medianoche no se
 * cambia de nota a quien está escribiendo.
 */
function useToday(): string {
  const { key } = useLocation();
  const [today, setToday] = useState(() => dayOf(new Date()));
  useEffect(() => {
    const look = () => {
      if (document.visibilityState === 'visible') setToday(dayOf(new Date()));
    };
    look();
    document.addEventListener('visibilitychange', look);
    return () => document.removeEventListener('visibilitychange', look);
  }, [key]);
  return today;
}

/** La nota de un día: `/day` es la de hoy. */
export default function Day() {
  const { day: asked } = useParams();
  const today = useToday();
  const { user } = useAuth();
  const { templates, failed } = useTemplates();
  // Aquí y no en cada día, para no volver a pedir las notas al cambiar de uno a otro.
  const own = useNotes();
  const ready = useRef(false);
  // Lo que se está apuntando, por dirección: a medianoche `/day` pasa a otra nota, y no se pierde.
  const [jots, setJots] = useState<Record<string, string>>({});
  if (asked !== undefined && !isDay(asked)) return <Navigate to="/day" replace />;

  const day = asked ?? today;
  // Una vez puesta, la nota no se quita aunque se vuelvan a pedir las listas.
  if (!own.isFetching && (!own.loadError || own.notes.length) && (templates || failed))
    ready.current = true;
  if (ready.current && user)
    return (
      <DayNote
        key={day}
        day={day}
        today={today}
        account={user.id}
        templates={templates ?? []}
        own={own}
        jot={jots[asked ?? ''] ?? ''}
        onJot={value => setJots(now => ({ ...now, [asked ?? '']: value }))}
      />
    );
  return (
    <div className="day-wait">
      {own.loadError && !own.isFetching ? (
        <div role="alert">
          <p>{own.loadError}</p>
          <button type="button" className="btn-primary" onClick={() => void own.loadNotes()}>
            Reintentar
          </button>
        </div>
      ) : (
        <p role="status">Cargando...</p>
      )}
    </div>
  );
}

/** El borrador del día, con un id que sale igual en todos los aparatos de la cuenta. */
function useDraftId(day: string, account: string, own: ReturnType<typeof useNotes>) {
  const { store } = usePhone();
  const [draftId, setDraftId] = useState<string>();
  const now = useRef({ store, own });
  now.current = { store, own };
  useEffect(() => {
    let left = false;
    void diaryNoteId(account, day).then(uuid => {
      if (left) return;
      const { store, own } = now.current;
      const id = `new:${uuid}`;
      const real = own.drafts.idOf(id);
      // La que hubo ese día está en la papelera: se empieza otra, no se escribe en aquella.
      const gone =
        store?.entry(uuid)?.trash || (real !== id && !own.notes.some(note => note.id === real));
      const mine = gone ? `new:${crypto.randomUUID()}` : id;
      newNote.starts(mine, { diaryDay: day });
      setDraftId(mine);
    });
    return () => {
      left = true;
    };
  }, [account, day]);
  return draftId;
}

interface DayNoteProps {
  day: string;
  today: string;
  account: string;
  templates: NoteTemplate[];
  own: ReturnType<typeof useNotes>;
  /** Lo escrito en la línea de apuntar, aún sin añadir. */
  jot: string;
  onJot: (value: string) => void;
}

function DayNote(props: DayNoteProps) {
  const draftId = useDraftId(props.day, props.account, props.own);
  return draftId ? (
    <DayEditor {...props} draftId={draftId} />
  ) : (
    <div className="day-wait">
      <p role="status">Cargando...</p>
    </div>
  );
}

function DayEditor({
  day,
  today,
  templates,
  own,
  jot,
  onJot,
  draftId,
}: DayNoteProps & { draftId: string }) {
  const navigate = useNavigate();
  const open = useOpenOwnNote();
  const { groups } = useFolders();
  const { notes, drafts, closing } = own;
  const [sharing, setSharing] = useState(false);
  const [adding, setAdding] = useState(false);
  const [uploading, setUploading] = useState(false);
  const isToday = day === today;

  const [blank] = useState(() => blankNote(draftId));
  // Lo que sale sin haber escrito nada. Un día pasado sale vacío: ya no se va a planear.
  const [start] = useState(() => ({
    title: day,
    content:
      day < today
        ? ''
        : fillTemplate(diaryTemplate(templates).content, {
            now: isToday ? new Date() : atTime(day, timeOf(new Date())),
            answers: {},
          }),
  }));
  const begun = !!draftStore.get(drafts.keyOf(draftId));
  const note =
    notes.find(({ id }) => id === drafts.idOf(draftId)) ??
    (begun ? blank : (noteOfDay(notes, day) ?? blank));
  const unborn = note === blank && !begun;

  // La nota no existe hasta que se cambia algo; entonces nace con el título y la plantilla.
  const paged = useMemo<NoteDrafts<Note>>(() => {
    const waiting = (one: Note) => one === blank && !draftStore.get(drafts.keyOf(draftId));
    return {
      ...drafts,
      valueOf: (one, field) => (waiting(one) ? start[field] : drafts.valueOf(one, field)),
      setField: (one, field, value) => {
        if (waiting(one)) {
          if (value === start[field]) return;
          drafts.setField(one, 'title', start.title);
          drafts.setField(one, 'content', start.content);
        }
        drafts.setField(one, field, value);
      },
    };
  }, [blank, draftId, drafts, start]);

  const { id } = note;
  const saved = !isNewNoteId(id);
  const entry = usePhone().store?.entry(id);
  const other = isClash(entry) ? entry?.other : undefined;
  useEffect(() => {
    if (saved) phone.opened(id);
  }, [id, saved]);

  const leave = () => navigate('/notes');
  const addImage = async (file: File) => {
    if (unborn) {
      drafts.setField(blank, 'title', start.title);
      drafts.setField(blank, 'content', start.content);
    }
    setUploading(true);
    try {
      await own.handleAddImage(note, file);
    } finally {
      setUploading(false);
    }
  };
  const remove = async () => {
    await own.handleDeleteNote(id);
    leave();
  };

  const before = isToday ? writtenBefore(notes, day) : undefined;
  const page: EditorPage = {
    heading: <DayHeading day={day} today={today} notes={notes} />,
    above: isToday
      ? text => (
          <>
            <DayReminders day={day} />
            <DayTasks day={day} />
            {before && <LeftOver before={before} day={day} text={text} />}
          </>
        )
      : undefined,
    foot:
      day > today
        ? undefined
        : text => <JotBar today={isToday} text={text} value={jot} onChange={onJot} />,
    unborn: unborn ? 'Se crea cuando escribas' : undefined,
    menuHeading: (
      <>
        <b>{longDay(day)}</b>
        <small>Se guarda en Diario como {day}.</small>
      </>
    ),
  };

  if (entry && other)
    return (
      <div className="day-page">
        <ClashView entry={entry} other={other} onClose={leave} />
      </div>
    );
  return (
    <div className="day-page">
      <NoteEditor
        note={note}
        drafts={paged}
        closing={closing}
        onClose={leave}
        page={page}
        images={note.attachments}
        onAddImage={file => void addImage(file)}
        onDeleteImage={image => void own.handleDeleteImage(id, image)}
        uploading={uploading}
        onOpenLink={open}
        canLink
        below={
          <>
            <DayAround day={day} today={today} notes={notes} groups={groups} onOpen={open} />
            {saved && <NoteMentions noteId={id} notes={notes} onOpen={open} />}
          </>
        }
        onShare={saved ? () => setSharing(true) : undefined}
        history={saved ? { path: `notes/${id}`, onNote: own.showSaved } : undefined}
        menu={[
          {
            label: 'Añadir una plantilla',
            detail: 'Al final de este día',
            onSelect: () => setAdding(true),
          },
          {
            label: 'Cambiar lo que sale cada día',
            detail: 'Los días ya escritos no cambian',
            onSelect: () => navigate('/templates/diario', { state: { from: 'day' } }),
          },
          ...(saved
            ? [
                { label: 'Imprimir / PDF', onSelect: () => own.handleExportNote('pdf', id) },
                { label: 'Descargar TXT', onSelect: () => own.handleExportNote('txt', id) },
                { label: 'Mover a la papelera', danger: true, onSelect: () => void remove() },
              ]
            : []),
        ]}
      />
      {adding && (
        <AddTemplate
          title="Añadir a este día"
          content={paged.valueOf(note, 'content') ?? ''}
          onAdd={content => {
            paged.setField(note, 'content', content);
            drafts.commit(note);
          }}
          onClose={() => setAdding(false)}
        />
      )}
      {sharing && saved && <ShareNote noteId={id} onClose={() => setSharing(false)} />}
    </div>
  );
}
