import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { CloseNote, DraftNote, isNewNoteId } from '../../services/draftStore';
import { imagesIn } from '../../utils/noteMarkdown';
import { NoteDrafts } from '../../hooks/useNoteDrafts';
import Dialog from '../Dialog';
import { ActionMenu, ActionMenuItem } from '../ActionMenu';
import { LocalIcon } from '../LocalIcon';
import { NoteTitle } from '../NoteTitle';
import type { NoteHistory } from './NoteHistory';
import NoteImage from './NoteImage';
import { NoteSearch } from './NoteSearch';
import { NoteText, NoteTextHandle } from './NoteText';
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
  /** Quien la comparte no enseña sus imágenes. */
  imagesHidden?: boolean;
  onAddImage?: (file: File) => void;
  onDeleteImage?: (id: string) => void;
  uploading?: boolean;
  /** Abrir la nota de un enlace del texto. */
  onOpenLink: (id: string) => void;
  /** Solo desde las notas propias: quien lea la de otra persona no podría abrir el enlace. */
  canLink?: boolean;
  /** Lo que va debajo del texto: quién la cita y sus recordatorios. */
  below?: React.ReactNode;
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
  imagesHidden,
  onAddImage,
  onDeleteImage,
  uploading = false,
  onOpenLink,
  canLink = false,
  below,
  pinned = false,
  onTogglePin,
  onShare,
  history,
  folderMenu = [],
  menu = [],
}: NoteEditorProps<T>) {
  const text = useRef<NoteTextHandle>(null);
  const [linking, setLinking] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const latest = useRef({ note, drafts, closing, readOnly });
  latest.current = { note, drafts, closing, readOnly };
  const content = drafts.valueOf(note, 'content') ?? '';
  const placed = useMemo(() => new Set(imagesIn(content).map(({ id }) => id)), [content]);
  /** Las que no tienen sitio en el texto van debajo de él. */
  const loose = images.filter(({ id }) => !placed.has(id.toLowerCase()));

  // Con el dedo, abrir una nota para leerla no debe sacar el teclado.
  const startInText = useRef(!readOnly && (isNewNoteId(note.id) || !touch())).current;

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
  // En un teléfono, la app que pasa a segundo plano puede no volver: no se espera para guardar.
  useEffect(() => {
    const hidden = () => {
      if (document.visibilityState === 'hidden') save();
    };
    document.addEventListener('visibilitychange', hidden);
    window.addEventListener('pagehide', save);
    return () => {
      document.removeEventListener('visibilitychange', hidden);
      window.removeEventListener('pagehide', save);
    };
  }, [save]);
  const change = (field: 'title' | 'content', value: string) => {
    drafts.setField(note, field, value);
    clearTimeout(timer.current);
    timer.current = setTimeout(save, AUTOSAVE_MS);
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
      ref={root}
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
          onEnter={() => text.current?.focus()}
        />
        <NoteText
          ref={text}
          value={content}
          onChange={value => change('content', value)}
          onBlur={save}
          readOnly={readOnly}
          autofocus={startInText && !inHistory}
          images={images}
          imagesHidden={imagesHidden}
          onOpenLink={onOpenLink}
          onWantLink={canLink ? () => setLinking(true) : undefined}
        />
        {loose.length > 0 && (
          <div className="note-editor-images">
            {loose.map((image, index) => (
              <NoteImage
                key={image.id}
                imageUrl={image.url}
                index={index}
                onDelete={onDeleteImage && !readOnly ? () => onDeleteImage(image.id) : undefined}
              />
            ))}
          </div>
        )}
        {below}
      </div>
      {!readOnly && (
        <div className="note-editor-tools">
          <button
            type="button"
            className="note-tool"
            aria-label="Título"
            title="Título"
            onClick={() => text.current?.heading()}
          >
            <LocalIcon className="fas fa-heading" />
          </button>
          <button
            type="button"
            className="note-tool"
            aria-label="Negrita"
            title="Negrita"
            onClick={() => text.current?.bold()}
          >
            <LocalIcon className="fas fa-bold" />
          </button>
          <button
            type="button"
            className="note-tool"
            aria-label="Lista con puntos"
            title="Lista con puntos"
            onClick={() => text.current?.list('bullet')}
          >
            <LocalIcon className="fas fa-list-ul" />
          </button>
          <button
            type="button"
            className="note-tool"
            aria-label="Lista numerada"
            title="Lista numerada"
            onClick={() => text.current?.list('number')}
          >
            <LocalIcon className="fas fa-list-ol" />
          </button>
          <button
            type="button"
            className="note-tool"
            aria-label="Lista con casillas"
            title="Lista con casillas"
            onClick={() => text.current?.list('task')}
          >
            <LocalIcon className="fas fa-check-square" />
          </button>
          {canLink && (
            <button
              type="button"
              className="note-tool"
              aria-label="Enlazar nota"
              title="Enlazar nota"
              onClick={() => setLinking(true)}
            >
              <LocalIcon className="fas fa-link" />
            </button>
          )}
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
      {linking && (
        <Dialog
          title="Enlazar nota"
          onClose={() => setLinking(false)}
          returnFocus={() => root.current?.querySelector('[data-note-content]') ?? null}
          preferReturn
        >
          <NoteSearch
            exclude={note.id}
            onPick={({ id }) => {
              setLinking(false);
              text.current?.link(id);
            }}
          />
        </Dialog>
      )}
    </>
  );
}
