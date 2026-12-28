import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { CloseNote, DraftNote, isNewNoteId } from '../../services/draftStore';
import { imagesIn } from '../../utils/noteMarkdown';
import type { GroupMember } from '../../types';
import { useAutosave } from '../../hooks/useAutosave';
import { NoteDrafts } from '../../hooks/useNoteDrafts';
import Dialog from '../Dialog';
import { ActionMenu, ActionMenuItem } from '../ActionMenu';
import { LocalIcon } from '../LocalIcon';
import { NoteTitle } from '../NoteTitle';
import { AssignTask } from './AssignTask';
import type { NoteHistory } from './NoteHistory';
import NoteImage from './NoteImage';
import { NoteSearch } from './NoteSearch';
import { NoteText, NoteTextHandle } from './NoteText';
import SaveStatus from './SaveStatus';
// La nota del día usa el editor sin NoteEditorHost: sin esto, al abrirla directamente no tenía estilo.
import '../../styles/noteEditor.css';

const IMAGE_TYPES = 'image/jpeg,image/png,image/webp,image/gif';

export interface EditorImage {
  id: string;
  url: string;
}

/** Lo que necesitan las piezas de una página para leer y cambiar el texto de la nota. */
export interface PageText {
  content: string;
  change: (content: string) => void;
}

/** La nota ocupa la pantalla entera y su título no se escribe: la nota del día. */
export interface EditorPage {
  /** En el sitio del título. */
  heading: React.ReactNode;
  /** Entre el título y el texto. */
  above?: (text: PageText) => React.ReactNode;
  /** Fijo abajo, tras las herramientas. */
  foot?: (text: PageText) => React.ReactNode;
  /** Lo que dice el estado mientras la nota no existe. */
  unborn?: string;
  /** Lo que se lee encima de las acciones del menú. */
  menuHeading?: React.ReactNode;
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
  /** Entre quiénes se reparten las tareas; sin ellos no se asignan. */
  members?: Pick<GroupMember, 'user_id' | 'username'>[];
  /** Lo que va debajo del texto: quién la cita y sus recordatorios. */
  below?: React.ReactNode;
  pinned?: boolean;
  onTogglePin?: () => void;
  onShare?: () => void;
  /** Dónde está el historial de la nota y qué hacer con la que sale de recuperar una versión. */
  history?: { path: string; onNote: (note: T) => void; me?: string };
  /** Carpetas con casilla: en cuáles está la nota. */
  folderMenu?: ActionMenuItem[];
  menu?: ActionMenuItem[];
  page?: EditorPage;
  /** Con qué empezar una nota nueva. Se va al escribir algo. */
  start?: React.ReactNode;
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
  members,
  below,
  pinned = false,
  onTogglePin,
  onShare,
  history,
  folderMenu = [],
  menu = [],
  page,
  start,
}: NoteEditorProps<T>) {
  const text = useRef<NoteTextHandle>(null);
  const [linking, setLinking] = useState(false);
  const [assigning, setAssigning] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const content = drafts.valueOf(note, 'content') ?? '';
  const placed = useMemo(() => new Set(imagesIn(content).map(({ id }) => id)), [content]);
  /** Las que no tienen sitio en el texto van debajo de él. */
  const loose = images.filter(({ id }) => !placed.has(id.toLowerCase()));

  const starting = !!start && isNewNoteId(note.id) && !content && !drafts.valueOf(note, 'title');
  const wasStarting = useRef(starting);
  useEffect(() => {
    // La pastilla que se ha pulsado ya no está: se sigue en el texto que ha puesto.
    if (wasStarting.current && !starting && document.activeElement === document.body && !touch())
      text.current?.focus();
    wasStarting.current = starting;
  }, [starting]);

  // Con el dedo, abrir una nota para leerla no debe sacar el teclado.
  const startInText = useRef(
    !readOnly && (page ? !touch() : isNewNoteId(note.id) || !touch())
  ).current;

  const { save, change } = useAutosave(note, drafts, closing, readOnly);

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
    void save();
    try {
      const module = await import('./NoteHistory');
      setHistory(() => module.NoteHistory);
    } catch {
      toast.error('No se ha podido abrir el historial. Recarga la página e inténtalo de nuevo.');
    }
  };

  const pageText: PageText = {
    content,
    change: value => {
      change('content', value);
      void save();
    },
  };

  const editor = (
    <div
      ref={root}
      className={page ? 'note-editor note-page' : 'note-editor'}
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
        {page && (
          <button
            type="button"
            className="note-tool"
            aria-label="Volver a las notas"
            title="Volver a las notas"
            onClick={onClose}
          >
            <LocalIcon className="fas fa-arrow-left" />
          </button>
        )}
        <div className="note-editor-info">
          {caption && <p className="note-editor-caption">{caption}</p>}
          {!readOnly && <SaveStatus note={note} drafts={drafts} />}
          {page?.unborn && <p className="note-editor-caption">{page.unborn}</p>}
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
        {(menu.length > 0 || page?.menuHeading) && (
          <ActionMenu
            label={page ? 'Más opciones' : 'Más acciones'}
            items={menu}
            heading={page?.menuHeading}
          />
        )}
        {!page && (
          <button
            type="button"
            className="note-tool"
            aria-label="Cerrar nota"
            title="Cerrar nota"
            onClick={onClose}
          >
            <LocalIcon className="fas fa-times" />
          </button>
        )}
      </div>
      <div className="note-editor-body">
        {page ? (
          page.heading
        ) : (
          <NoteTitle
            value={drafts.valueOf(note, 'title')}
            focused
            onChange={readOnly ? undefined : value => change('title', value)}
            onBlur={save}
            onEnter={() => text.current?.focus()}
          />
        )}
        {page?.above?.(pageText)}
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
          onWantPerson={members ? () => setAssigning(true) : undefined}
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
          {members && (
            <button
              type="button"
              className="note-tool"
              aria-label="Asignar a alguien"
              title="Asignar a alguien"
              onClick={() => setAssigning(true)}
            >
              <LocalIcon className="fas fa-user" />
            </button>
          )}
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
      {starting && start}
      {page?.foot?.(pageText)}
    </div>
  );
  return (
    <>
      {History && history && (
        <History<T>
          path={history.path}
          blocked={['error', 'conflict'].includes(drafts.state(note.id))}
          flush={save}
          onNote={history.onNote}
          me={history.me}
          onBack={() => setHistory(null)}
        />
      )}
      {editor}
      {assigning && members && (
        <AssignTask
          members={members}
          now={text.current?.assigned() ?? null}
          returnFocus={() => root.current?.querySelector('[data-note-content]') ?? null}
          onClose={() => setAssigning(false)}
          onPick={(id, due) => {
            setAssigning(false);
            text.current?.person(id, due);
          }}
        />
      )}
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
