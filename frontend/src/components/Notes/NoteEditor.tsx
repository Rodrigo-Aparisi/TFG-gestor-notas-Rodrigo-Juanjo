import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { CloseNote, DraftNote, isNewNoteId } from '../../services/draftStore';
import { NoteDrafts } from '../../hooks/useNoteDrafts';
import { asBullet, continueList, TextEdit, toggleList } from '../../utils/noteList';
import { ActionMenu, ActionMenuItem } from '../ActionMenu';
import { LocalIcon } from '../LocalIcon';
import { NoteTitle } from '../NoteTitle';
import type { NoteHistory } from './NoteHistory';
import NoteImage from './NoteImage';
import SaveStatus from './SaveStatus';

const AUTOSAVE_MS = 800;
const IMAGE_TYPES = 'image/jpeg,image/png,image/webp,image/gif';

export interface EditorImage {
  id: string;
  url: string;
}

interface NoteEditorProps<T extends DraftNote> {
  note: T;
  drafts: NoteDrafts<T>;
  /** Qué hacer con una nota nueva que se cierra vacía. */
  closing: CloseNote;
  onClose: () => void;
  readOnly?: boolean;
  /** De quién es o en qué carpeta está. */
  caption?: React.ReactNode;
  images?: EditorImage[];
  onAddImage?: (file: File) => void;
  onDeleteImage?: (id: string) => void;
  uploading?: boolean;
  pinned?: boolean;
  onTogglePin?: () => void;
  onShare?: () => void;
  /** Dónde está el historial de la nota y qué hacer con la que sale de recuperar una versión. */
  history?: { path: string; onNote: (note: T) => void };
  /** Carpetas con casilla: en cuáles está la nota. */
  folderMenu?: ActionMenuItem[];
  menu?: ActionMenuItem[];
}

const touch = () => Boolean(window.matchMedia?.('(pointer: coarse)')?.matches);

/**
 * El único sitio donde se escribe una nota: nueva o existente, propia, compartida o de un grupo.
 * Guarda solo, y al cerrarse guarda lo que quede.
 */
export function NoteEditor<T extends DraftNote>({
  note,
  drafts,
  closing,
  onClose,
  readOnly = false,
  caption,
  images = [],
  onAddImage,
  onDeleteImage,
  uploading = false,
  pinned = false,
  onTogglePin,
  onShare,
  history,
  folderMenu = [],
  menu = [],
}: NoteEditorProps<T>) {
  const text = useRef<HTMLTextAreaElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const latest = useRef({ note, drafts, closing, readOnly });
  latest.current = { note, drafts, closing, readOnly };
  const content = drafts.valueOf(note, 'content') ?? '';

  // Con el dedo, abrir una nota para leerla no debe sacar el teclado.
  const startInText = useRef(!readOnly && (isNewNoteId(note.id) || !touch())).current;
  useLayoutEffect(() => {
    const end = text.current?.value.length ?? 0;
    text.current?.setSelectionRange(end, end);
  }, []);

  const save = useCallback(() => {
    clearTimeout(timer.current);
    const now = latest.current;
    if (!now.readOnly) void now.drafts.commit(now.note);
  }, []);
  useEffect(
    () => () => {
      clearTimeout(timer.current);
      const now = latest.current;
      if (!now.readOnly) void now.drafts.close(now.note, now.closing);
    },
    []
  );
  const change = (field: 'title' | 'content', value: string) => {
    drafts.setField(note, field, value);
    clearTimeout(timer.current);
    timer.current = setTimeout(save, AUTOSAVE_MS);
  };

  // Al cambiar el texto por código, el navegador manda el cursor al final: hay que devolverlo.
  const cursor = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (cursor.current === null) return;
    text.current?.setSelectionRange(cursor.current, cursor.current);
    cursor.current = null;
  });
  const apply = (edit: TextEdit) => {
    cursor.current = edit.cursor;
    change('content', edit.text);
  };
  const list = (kind: 'bullet' | 'number') => {
    const area = text.current;
    if (!area) return;
    apply(toggleList(content, area.selectionStart, area.selectionEnd, kind));
    area.focus({ preventScroll: true });
  };

  // El historial se carga al abrirlo. Mientras, el editor sigue montado y escondido: así no se
  // cierra el borrador ni se pierde por dónde se iba.
  const [History, setHistory] = useState<typeof NoteHistory | null>(null);
  const historyButton = useRef<HTMLButtonElement>(null);
  const wasInHistory = useRef(false);
  const inHistory = !!(History && history);
  useLayoutEffect(() => {
    if (wasInHistory.current && !inHistory) historyButton.current?.focus({ preventScroll: true });
    wasInHistory.current = inHistory;
  }, [inHistory]);
  const openHistory = async () => {
    save();
    try {
      const module = await import('./NoteHistory');
      setHistory(() => module.NoteHistory);
    } catch {
      toast.error('No se ha podido abrir el historial. Recarga la página e inténtalo de nuevo.');
    }
  };

  const editor = (
    <div
      className="note-editor"
      hidden={inHistory}
      tabIndex={-1}
      data-autofocus={startInText || inHistory ? undefined : ''}
      onKeyDown={event => {
        if (event.key !== 'Enter' || !(event.ctrlKey || event.metaKey)) return;
        event.preventDefault();
        onClose();
      }}
    >
      <div className="note-editor-header">
        <div className="note-editor-info">
          {caption && <p className="note-editor-caption">{caption}</p>}
          {!readOnly && <SaveStatus note={note} drafts={drafts} />}
        </div>
        {onTogglePin && (
          <button
            type="button"
            className={`note-tool${pinned ? ' chosen' : ''}`}
            aria-pressed={pinned}
            aria-label="Fijar nota"
            title={pinned ? 'Desfijar nota' : 'Fijar nota'}
            onClick={onTogglePin}
          >
            <LocalIcon className="fas fa-thumbtack" />
          </button>
        )}
        {history && (
          <button
            ref={historyButton}
            type="button"
            className="note-tool"
            aria-label="Historial"
            title="Historial"
            onClick={() => void openHistory()}
          >
            <LocalIcon className="fas fa-history" />
          </button>
        )}
        {folderMenu.length > 0 && (
          <ActionMenu
            label="Carpetas"
            icon={<LocalIcon className="fas fa-folder" />}
            items={folderMenu}
          />
        )}
        {onShare && (
          <button
            type="button"
            className="note-tool"
            aria-label="Compartir nota"
            title="Compartir nota"
            onClick={onShare}
          >
            <LocalIcon className="fas fa-share-alt" />
          </button>
        )}
        {menu.length > 0 && <ActionMenu label="Más acciones" items={menu} />}
        <button
          type="button"
          className="note-tool"
          aria-label="Cerrar nota"
          title="Cerrar nota"
          onClick={onClose}
        >
          <LocalIcon className="fas fa-times" />
        </button>
      </div>
      <div className="note-editor-body">
        <NoteTitle
          value={drafts.valueOf(note, 'title')}
          focused
          onChange={readOnly ? undefined : value => change('title', value)}
          onBlur={save}
          onEnter={() => text.current?.focus({ preventScroll: true })}
        />
        <textarea
          ref={text}
          className="note-editor-text"
          aria-label="Contenido de la nota"
          data-note-content=""
          data-autofocus={startInText && !inHistory ? '' : undefined}
          placeholder={readOnly ? '' : 'Escribe aquí'}
          readOnly={readOnly}
          value={content}
          onChange={event => {
            const { value, selectionStart } = event.target;
            const listed = asBullet(value, selectionStart);
            if (listed !== value) cursor.current = selectionStart;
            change('content', listed);
          }}
          onBlur={save}
          onKeyDown={event => {
            if (
              readOnly ||
              event.key !== 'Enter' ||
              event.shiftKey ||
              event.ctrlKey ||
              event.metaKey ||
              event.nativeEvent.isComposing
            )
              return;
            const { selectionStart, selectionEnd } = event.currentTarget;
            const edit = continueList(content, selectionStart, selectionEnd);
            if (!edit) return;
            event.preventDefault();
            apply(edit);
          }}
        />
        {images.length > 0 && (
          <div className="note-editor-images">
            {images.map((image, index) => (
              <NoteImage
                key={image.id}
                imageUrl={image.url}
                index={index}
                onDelete={onDeleteImage && !readOnly ? () => onDeleteImage(image.id) : undefined}
              />
            ))}
          </div>
        )}
      </div>
      {!readOnly && (
        <div className="note-editor-tools">
          <button
            type="button"
            className="note-tool"
            aria-label="Lista con puntos"
            title="Lista con puntos"
            onClick={() => list('bullet')}
          >
            <LocalIcon className="fas fa-list-ul" />
          </button>
          <button
            type="button"
            className="note-tool"
            aria-label="Lista numerada"
            title="Lista numerada"
            onClick={() => list('number')}
          >
            <LocalIcon className="fas fa-list-ol" />
          </button>
          {onAddImage && (
            <>
              <button
                type="button"
                className="note-tool"
                aria-label="Añadir imagen"
                title="Añadir imagen"
                disabled={uploading}
                onClick={() => file.current?.click()}
              >
                <LocalIcon className="fas fa-image" />
              </button>
              <input
                ref={file}
                type="file"
                hidden
                accept={IMAGE_TYPES}
                data-note-image-input=""
                onChange={event => {
                  const chosen = event.target.files?.[0];
                  event.target.value = '';
                  if (chosen) onAddImage(chosen);
                }}
              />
              {uploading && <span role="status">Subiendo imagen...</span>}
            </>
          )}
        </div>
      )}
    </div>
  );
  return (
    <>
      {History && history && (
        <History<T>
          path={history.path}
          blocked={['error', 'conflict'].includes(drafts.state(note.id))}
          flush={() => {
            clearTimeout(timer.current);
            return drafts.commit(note);
          }}
          onNote={history.onNote}
          onBack={() => setHistory(null)}
        />
      )}
      {editor}
    </>
  );
}
