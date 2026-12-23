import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { draftStore } from '../../services/draftStore';
import {
  noteHistory,
  NoteVersion,
  NoteVersions,
  VersionDetail,
  VersionText,
} from '../../services/noteHistory';
import { useNoteLinks } from '../../hooks/useNoteLinks';
import { isSessionClosedError } from '../../services/tokenStore';
import { undoToast } from '../../services/undoToast';
import { NoteConflictError } from '../../utils/apiError';
import { getFriendlyErrorMessage } from '../../utils/errorMessages';
import { nameImages, nameLinks } from '../../utils/noteMarkdown';
import { textDiff } from '../../utils/textDiff';
import { FormattedText } from '../FormattedText';
import { LocalIcon } from '../LocalIcon';
import { dayName, dayOf, timeOf } from '../Reminders/reminderDates';
import '../../styles/noteHistory.css';

interface NoteHistoryProps<T> {
  /** La ruta de la nota en el servidor. */
  path: string;
  /** Hay texto que no se ha podido guardar: recuperar otra versión lo dejaría en el aire. */
  blocked: boolean;
  /** Guarda lo que quede por guardar, para que el historial lo tenga. */
  flush: () => Promise<void>;
  onNote: (note: T) => void;
  onBack: () => void;
}

const CHANGED_SINCE =
  'La nota ha cambiado mientras tanto. La lista ya está al día: vuelve a mirar.';

const today = () => dayOf(new Date());
/** "9:15" si fue el mismo día que `other`; si no, con el día delante. */
const momentOf = (moment: string, other: string): string => {
  const date = new Date(moment);
  const day = dayOf(date);
  return day === dayOf(new Date(other))
    ? timeOf(date)
    : `${dayName(day, today()).toLowerCase()} a las ${timeOf(date)}`;
};
const reasonOf = (version: NoteVersion, before?: NoteVersion): string => {
  if (version.origin === 'before_format') return 'Antes de pasar a texto con formato';
  if (version.origin === 'start') {
    if (before?.origin === 'before_format') return 'Al pasar a texto con formato';
    return before ? 'Cambio de autor desconocido' : 'Como estaba al empezar el historial';
  }
  const author = version.author ?? 'Cuenta eliminada';
  return version.restoredFrom
    ? `${author}, recuperada la de ${momentOf(version.restoredFrom, version.savedAt)}`
    : author;
};
const byDay = (versions: NoteVersion[]) => {
  const days: { day: string; versions: NoteVersion[] }[] = [];
  for (const version of versions) {
    const day = dayOf(new Date(version.savedAt));
    if (days.at(-1)?.day !== day) days.push({ day, versions: [] });
    days.at(-1)?.versions.push(version);
  }
  return days;
};

/** Los cambios se marcan sobre lo que se lee: un enlace, con el nombre de su nota. */
const marked = (changes: ReturnType<typeof textDiff>) =>
  changes?.map(({ added, removed, value }, index) => {
    if (added) return <ins key={index}>{value}</ins>;
    if (removed) return <del key={index}>{value}</del>;
    return <React.Fragment key={index}>{value}</React.Fragment>;
  });

/** Para comparar dos versiones: con nombres en lugar de ids. */
const readable = (content: string) => nameLinks(nameImages(content));

function Text({ now, before }: { now: VersionText; before: VersionText | null }) {
  const title = useMemo(() => before && marked(textDiff(before.title, now.title)), [before, now]);
  const links = useNoteLinks();
  const content = useMemo(
    () => before && marked(textDiff(readable(before.content), readable(now.content))),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- los nombres cambian con `links`
    [before, now, links]
  );
  return (
    <>
      {before && !(title && content) && (
        <p className="history-note">Hay demasiados cambios para marcarlos: así quedó el texto.</p>
      )}
      {(now.title || before?.title) && <p className="history-title">{title ?? now.title}</p>}
      <div className="history-content">{content ?? <FormattedText text={now.content} />}</div>
      {!before && !now.title && !now.content && <p className="history-note">Nota vacía</p>}
    </>
  );
}

/** Las versiones de una nota: cómo estaba, qué cambió y volver a una de ellas. */
export function NoteHistory<T extends { version?: number }>({
  path,
  blocked,
  flush,
  onNote,
  onBack,
}: NoteHistoryProps<T>) {
  const root = useRef<HTMLDivElement>(null);
  const side = useRef<HTMLDivElement>(null);
  const toList = useRef<HTMLButtonElement>(null);
  const [found, setFound] = useState<NoteVersions | null>(null);
  const [listError, setListError] = useState('');
  const [round, setRound] = useState(0);
  const [chosen, setChosen] = useState<string | null>(null);
  const [detail, setDetail] = useState<VersionDetail | null>(null);
  const [detailError, setDetailError] = useState('');
  const [showChanges, setShowChanges] = useState(true);
  const [restoring, setRestoring] = useState(false);

  const save = useRef(flush);
  save.current = flush;
  const open = useRef(false);
  useLayoutEffect(() => {
    open.current = true;
    root.current?.focus({ preventScroll: true });
    return () => {
      open.current = false;
    };
  }, []);

  useEffect(() => {
    const request = new AbortController();
    setListError('');
    const load = async () => {
      try {
        await save.current();
        const list = await noteHistory.list(path, request.signal);
        if (!request.signal.aborted) setFound(list);
      } catch (error) {
        if (request.signal.aborted || isSessionClosedError(error)) return;
        setListError(getFriendlyErrorMessage(error, 'No se ha podido cargar el historial.'));
      }
    };
    void load();
    return () => request.abort();
  }, [path, round]);

  const versions = found?.versions ?? [];
  const current = versions[0]?.id;
  const shown = chosen ?? current;
  useEffect(() => {
    if (!shown) return;
    const request = new AbortController();
    setDetail(null);
    setDetailError('');
    noteHistory.read(path, shown, request.signal).then(
      version => {
        if (!request.signal.aborted) setDetail(version);
      },
      error => {
        if (request.signal.aborted || isSessionClosedError(error)) return;
        setDetailError(getFriendlyErrorMessage(error, 'No se ha podido cargar esta versión.'));
      }
    );
    return () => request.abort();
    // `found`: al recargar la lista se vuelve a pedir, porque la versión actual puede haber crecido.
  }, [path, shown, found]);

  // En estrecho se ve la lista o la versión, no las dos: el foco va con lo que se ve.
  const listHidden = useCallback(
    () => !!side.current && getComputedStyle(side.current).display === 'none',
    []
  );
  const last = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (chosen) {
      if (listHidden()) toList.current?.focus({ preventScroll: true });
    } else if (last.current) {
      side.current
        ?.querySelector<HTMLElement>(`[data-version="${last.current}"]`)
        ?.focus({ preventScroll: true });
    }
    last.current = chosen;
  }, [chosen, listHidden]);

  const recover = async (id: string) => {
    if (!found) return;
    const epoch = draftStore.epoch();
    setRestoring(true);
    try {
      const { note, replaced } = await noteHistory.restore<T>(path, id, found.version);
      if (epoch !== draftStore.epoch()) return;
      onNote(note);
      // Cerrado antes de la respuesta, `onBack` cerraría el historial que se haya abierto después.
      if (open.current) onBack();
      undoToast({
        id: 'note-restored',
        text: 'Versión recuperada',
        failed: 'No se ha podido deshacer. La versión que había sigue en el historial.',
        undo: async () => {
          try {
            const undone = await noteHistory.restore<T>(path, replaced, note.version ?? 0);
            if (epoch === draftStore.epoch()) onNote(undone.note);
          } catch (error) {
            if (!(error instanceof NoteConflictError)) throw error;
            throw new Error(
              'La nota ha cambiado después, así que no se deshace. La versión que había sigue en el historial.'
            );
          }
        },
      });
    } catch (error) {
      if (isSessionClosedError(error) || epoch !== draftStore.epoch()) return;
      if (error instanceof NoteConflictError) {
        onNote(error.note as unknown as T);
        setRound(before => before + 1);
        toast.error(CHANGED_SINCE);
      } else {
        toast.error(getFriendlyErrorMessage(error, 'No se ha podido recuperar la versión.'));
      }
    } finally {
      setRestoring(false);
    }
  };

  const now = today();
  return (
    <div
      ref={root}
      className={`note-history${chosen ? ' seeing' : ''}`}
      role="group"
      aria-label="Historial de la nota"
      tabIndex={-1}
      data-autofocus=""
      onKeyDown={event => {
        if (event.key !== 'Escape') return;
        event.preventDefault();
        event.stopPropagation();
        if (chosen && listHidden()) setChosen(null);
        else onBack();
      }}
    >
      <div ref={side} className="history-side">
        <div className="history-head">
          <button
            type="button"
            className="note-tool"
            aria-label="Volver a la nota"
            title="Volver a la nota"
            onClick={onBack}
          >
            <LocalIcon className="fas fa-chevron-left" />
          </button>
          <h2>Historial</h2>
        </div>
        <div className="history-list">
          {!found && !listError && <p role="status">Cargando historial...</p>}
          {listError && (
            <div role="alert">
              <p>{listError}</p>
              <button type="button" onClick={() => setRound(before => before + 1)}>
                Reintentar
              </button>
            </div>
          )}
          {byDay(versions).map(({ day, versions: ofDay }) => (
            <section key={day}>
              <h3>{dayName(day, now)}</h3>
              <ul>
                {ofDay.map(version => (
                  <li key={version.id}>
                    <button
                      type="button"
                      className="history-version"
                      data-version={version.id}
                      aria-current={version.id === shown || undefined}
                      onClick={() => setChosen(version.id)}
                    >
                      <span>
                        {timeOf(new Date(version.savedAt))}
                        {version.id === current && ', la de ahora'}
                      </span>
                      <small>{reasonOf(version, versions[versions.indexOf(version) + 1])}</small>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </div>
      <div className="history-detail">
        <div className="history-head">
          <button
            ref={toList}
            type="button"
            className="note-tool history-to-list"
            aria-label="Volver a la lista de versiones"
            title="Volver a la lista de versiones"
            onClick={() => setChosen(null)}
          >
            <LocalIcon className="fas fa-chevron-left" />
          </button>
          {detail?.previous && (
            <div className="history-mode" role="group" aria-label="Qué enseñar">
              <button type="button" aria-pressed={showChanges} onClick={() => setShowChanges(true)}>
                Qué cambió
              </button>
              <button
                type="button"
                aria-pressed={!showChanges}
                onClick={() => setShowChanges(false)}
              >
                Cómo quedó
              </button>
            </div>
          )}
          {detail && shown !== current && (
            <button
              type="button"
              className="btn-primary history-restore"
              disabled={blocked || restoring}
              onClick={() => void recover(detail.version.id)}
            >
              Recuperar esta versión
            </button>
          )}
        </div>
        <div className="history-body" tabIndex={0} role="region" aria-label="Texto de la versión">
          {blocked && (
            <p className="history-note" role="alert">
              Tienes texto sin guardar. Vuelve a la nota y guárdalo antes de recuperar una versión.
            </p>
          )}
          {shown && !detail && !detailError && <p role="status">Cargando versión...</p>}
          {detailError && (
            <div role="alert">
              <p>{detailError}</p>
              <button type="button" onClick={() => setRound(before => before + 1)}>
                Reintentar
              </button>
            </div>
          )}
          {detail && <Text now={detail.version} before={showChanges ? detail.previous : null} />}
        </div>
        {detail && (
          <p className="history-foot">
            {detail.previous
              ? 'Se compara con la versión anterior.'
              : 'Es la primera versión guardada.'}{' '}
            Los guardados seguidos de una misma persona se juntan en una sola versión. Las imágenes
            no entran en el historial.
          </p>
        )}
      </div>
    </div>
  );
}
