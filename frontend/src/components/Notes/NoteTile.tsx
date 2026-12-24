import React, { useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import { DraftNote, draftStore } from '../../services/draftStore';
import { getTimeAgo } from '../../utils/dateFormatter';
import { FormattedText } from '../FormattedText';
import { useNoteLinks } from '../../hooks/useNoteLinks';
import { noteExcerpt, noteTitle } from '../../utils/noteTitle';
import { ActionMenu, ActionMenuItem } from '../ActionMenu';
import { LocalIcon } from '../LocalIcon';
import { UploadMark } from '../Phone/UploadMark';
import { useUpload } from '../Phone/uploads';
import { PrivateImage } from '../PrivateImage';
import '../../styles/notes.css';

export interface NoteTileProps {
  note: DraftNote & { created_at?: string; diary_day?: string | null };
  /** De qué lista es: la misma que usa su editor para guardar lo que se escribe. */
  scope?: string;
  onOpen: (id: string) => void;
  image?: string;
  /** Color de la carpeta en la que se está. */
  accent?: string;
  background?: string | null;
  /** De quién es, o qué se puede hacer con ella. */
  footer?: React.ReactNode;
  /** Botones propios, debajo de todo. */
  actions?: React.ReactNode;
  pinned?: boolean;
  onTogglePin?: () => void;
  menu?: ActionMenuItem[];
  marked?: boolean;
  /** Solo mientras se están seleccionando varias. */
  onToggleMark?: () => void;
  /** En una línea, para la lista. */
  row?: boolean;
  /** Es la que se ve ahora al lado de la lista. */
  current?: boolean;
}

const controls = (tile: Element) => [...tile.querySelectorAll<HTMLElement>('button, input')];

/**
 * Una tarjeta que se va con el foco dentro lo dejaría en ninguna parte. Si es la misma nota que
 * cambia de columna, sigue en el mismo botón; si ya no está, pasa al contenido de la página.
 */
function useFocusKept(tile: React.RefObject<HTMLDivElement>) {
  useLayoutEffect(() => {
    const element = tile.current;
    return () => {
      const active = document.activeElement;
      if (!element || !active || !element.contains(active)) return;
      const { noteId } = element.dataset;
      const position = controls(element).findIndex(control => control === active);
      queueMicrotask(() => {
        if (document.activeElement !== document.body) return;
        const again = [...document.querySelectorAll<HTMLElement>('[data-note-id]')].find(
          other => other.dataset.noteId === noteId
        );
        const target =
          (again && controls(again)[position]) ?? document.querySelector<HTMLElement>('main');
        if (!target) return;
        if (target.matches('main')) target.tabIndex = -1;
        target.focus({ preventScroll: true });
      });
    };
  }, [tile]);
}

/** Una nota en una lista: enseña y abre. Se escribe siempre en el editor. */
export default function NoteTile({
  note,
  scope = 'notes',
  onOpen,
  image,
  accent,
  background,
  footer,
  actions,
  pinned = false,
  onTogglePin,
  menu = [],
  marked = false,
  onToggleMark,
  row = false,
  current = false,
}: NoteTileProps) {
  const tile = useRef<HTMLDivElement>(null);
  useFocusKept(tile);
  // Lo que se está escribiendo se ve ya en la tarjeta, sin esperar a que se guarde.
  useSyncExternalStore(draftStore.subscribe, draftStore.snapshot);
  const key = `${scope}:${note.id}`;
  const shown = {
    title: draftStore.value(note, key, 'title'),
    content: draftStore.value(note, key, 'content'),
    diary_day: note.diary_day,
  };
  const upload = useUpload(scope === 'notes' ? note.id : undefined);
  useNoteLinks();
  const name = noteTitle(shown);
  const excerpt = noteExcerpt(shown);

  return (
    <div
      ref={tile}
      className={`note-card${row ? ' note-row' : ''}${current ? ' current' : ''}${marked ? ' marked' : ''}${upload === 'clash' ? ' clash' : ''}`}
      data-note-id={note.id}
      style={{
        ...(accent && upload !== 'clash' ? { borderColor: accent, borderWidth: '2px' } : {}),
        ...(background ? { backgroundColor: background } : {}),
      }}
    >
      <div className="note-head">
        {onToggleMark && (
          <input
            type="checkbox"
            className="note-check"
            checked={marked}
            onChange={onToggleMark}
            aria-label={`${marked ? 'Desmarcar' : 'Marcar'} nota: ${name}`}
          />
        )}
        <button
          type="button"
          className="note-open"
          aria-current={current || undefined}
          onClick={() => onOpen(note.id)}
        >
          {name}
        </button>
        <div className="note-actions">
          {onTogglePin && (
            <button
              type="button"
              className={`action-button${pinned ? ' pinned' : ''}`}
              title={pinned ? 'Desfijar nota' : 'Fijar nota'}
              aria-label={pinned ? 'Desfijar nota' : 'Fijar nota'}
              aria-pressed={pinned}
              onClick={onTogglePin}
            >
              <LocalIcon className="fas fa-thumbtack" />
            </button>
          )}
          {menu.length > 0 && (
            <ActionMenu
              label="Más acciones"
              items={[
                // En una tarjeta estrecha no cabe el botón de fijar: siempre está también aquí.
                ...(onTogglePin
                  ? [{ label: pinned ? 'Desfijar nota' : 'Fijar nota', onSelect: onTogglePin }]
                  : []),
                ...menu,
              ]}
            />
          )}
        </div>
      </div>
      {excerpt && (
        <p className="note-excerpt">
          <FormattedText text={excerpt} />
        </p>
      )}
      {image && <PrivateImage src={image} alt="" className="note-thumb" />}
      <div className="note-foot">
        {upload ? (
          <UploadMark upload={upload} />
        ) : (
          note.created_at && <span className="note-date">{getTimeAgo(note.created_at)}</span>
        )}
        {footer}
      </div>
      {actions}
    </div>
  );
}
