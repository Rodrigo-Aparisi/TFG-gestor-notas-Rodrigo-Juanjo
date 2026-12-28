import { useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { FaRedo } from 'react-icons/fa';
import { useFolders } from '../../contexts/FoldersContext';
import { useTemplates } from '../../contexts/TemplatesContext';
import { useOffline, useWhyNot } from '../../hooks/usePhone';
import { useTemplateEditing } from '../../hooks/useTemplateEditing';
import type { EditView, TemplateEdit } from '../../services/templateEdits';
import { undoToast } from '../../services/undoToast';
import type { NoteTemplate } from '../../types';
import { getFriendlyErrorMessage } from '../../utils/errorMessages';
import { reminderText, repeatText } from '../../utils/templates';
import { ActionMenu } from '../ActionMenu';
import { LocalIcon } from '../LocalIcon';
import { NoteText, type NoteTextHandle } from '../Notes/NoteText';
import { FolderSheet, ReminderSheet, RepeatSheet, TextSheet } from './sheets';
// Abierta por su dirección, nadie más ha traído los estilos del editor.
import '../../styles/noteEditor.css';
import '../../styles/day.css';
import '../../styles/templates.css';

function EditStatus({
  view: { state, error },
  edit,
  onSeeTheirs,
  onDrop,
}: {
  view: Pick<EditView, 'state' | 'error'>;
  edit: TemplateEdit;
  onSeeTheirs: () => void;
  onDrop: () => void;
}) {
  if (state === 'failed') {
    return (
      <div role="alert" className="template-warning">
        <p>{error}</p>
        <button type="button" onClick={() => void edit.flush()}>
          Reintentar
        </button>
      </div>
    );
  }
  if (state === 'changed') {
    return (
      <div role="alert" className="template-warning">
        <p>Esta plantilla se ha cambiado en otro sitio mientras la escribías aquí.</p>
        <button type="button" onClick={() => void edit.keepMine()}>
          Quedarme con esta
        </button>
        <button type="button" onClick={onSeeTheirs}>
          Quedarme con la otra
        </button>
      </div>
    );
  }
  if (state === 'gone') {
    return (
      <div role="alert" className="template-warning">
        <p>Esta plantilla se ha quitado en otro sitio.</p>
        <button type="button" onClick={() => void edit.keepMine()}>
          Guardarla de nuevo
        </button>
        <button type="button" onClick={onDrop}>
          Dejarla quitada
        </button>
      </div>
    );
  }
  return null;
}

type Sheet = 'name' | 'question' | 'folder' | 'reminder' | 'repeat';

/** Una plantilla, abierta. Se guarda sola, como las notas. */
export function TemplateEditor({
  editKey,
  template,
  naming,
  backLabel,
  onBack,
}: {
  editKey: string;
  template: NoteTemplate;
  /** Recién creada: se empieza por el nombre. */
  naming: boolean;
  backLabel: string;
  onBack: () => void;
}) {
  const { edit, text, state, error } = useTemplateEditing(editKey, template);
  const { save, remove, reload } = useTemplates();
  const { groups } = useFolders();
  const offline = useOffline();
  const whyNot = useWhyNot('Sin conexión puedes usar tus plantillas, pero no cambiarlas.');
  const [sheet, setSheet] = useState<Sheet | null>(naming ? 'name' : null);
  const [removing, setRemoving] = useState(false);
  const title = useRef<NoteTextHandle>(null);
  const content = useRef<NoteTextHandle>(null);
  /** El último campo en el que se escribió: ahí va lo que se añade. */
  const field = useRef(content);
  const { isDiary } = template;
  const readOnly = offline || removing;

  const change = (patch: Partial<typeof text>) => {
    setSheet(null);
    edit.change(patch);
  };
  const quit = async () => {
    setRemoving(true);
    await edit.flush();
    const { template: last, text: written } = edit.view;
    try {
      await remove(last.id);
    } catch (failure) {
      setRemoving(false);
      toast.error(getFriendlyErrorMessage(failure, 'No se ha podido quitar la plantilla'));
      return;
    }
    edit.forget();
    onBack();
    undoToast({
      id: `template-${last.id}`,
      text: 'Plantilla quitada',
      undo: async () => void (await save({ ...last, version: 0 }, written)),
      failed: 'No se ha podido recuperar la plantilla',
    });
  };

  const folder = groups.find(({ id }) => id === String(text.folderId));
  const rows: { sheet: Sheet; icon: React.ReactNode; name: string; value: string }[] = [
    {
      sheet: 'folder',
      icon: <LocalIcon className="fas fa-folder" />,
      name: 'Carpeta',
      value: folder?.name ?? 'Sin carpeta',
    },
    {
      sheet: 'reminder',
      icon: <LocalIcon className="fas fa-calendar-alt" />,
      name: 'Recordatorio de la nota',
      value: text.reminder ? reminderText(text.reminder) : 'Ninguno',
    },
    {
      sheet: 'repeat',
      icon: <FaRedo aria-hidden />,
      name: 'Empezarla cada cierto tiempo',
      value: text.repeat ? repeatText(text.repeat) : 'Nunca',
    },
  ];

  return (
    <div className="note-editor note-page template-page">
      <div className="note-editor-header">
        <button
          type="button"
          className="note-tool"
          aria-label={backLabel}
          title={backLabel}
          onClick={onBack}
        >
          <LocalIcon className="fas fa-arrow-left" />
        </button>
        <div className="note-editor-info">
          <h1 className="note-editor-caption">Plantilla {text.name}</h1>
          <p className="saving-indicator" role="status">
            {state === 'saving' || state === 'waiting' ? 'Guardando...' : ''}
          </p>
        </div>
        {!readOnly && (
          <ActionMenu
            label="Más acciones"
            items={
              isDiary
                ? [
                    {
                      label: 'Dejarla en blanco',
                      detail: 'La nota del día siempre tiene una plantilla',
                      disabled: !text.content,
                      onSelect: () => change({ content: '' }),
                    },
                  ]
                : [
                    { label: 'Cambiar el nombre', onSelect: () => setSheet('name') },
                    {
                      label: 'Quitar esta plantilla',
                      detail: 'Las notas que empezaste con ella se quedan',
                      danger: true,
                      onSelect: () => void quit(),
                    },
                  ]
            }
          />
        )}
      </div>

      <div className="note-editor-body">
        {offline && <p className="template-warning">{whyNot}</p>}
        <EditStatus
          view={{ state, error }}
          edit={edit}
          onSeeTheirs={() => {
            edit.takeTheirs();
            void reload();
          }}
          onDrop={() => {
            edit.forget();
            void reload();
            onBack();
          }}
        />
        {isDiary ? (
          <p className="quiet-text template-about">
            Esto sale cada día al abrir Hoy. El título es la fecha.
          </p>
        ) : (
          <div className="template-title" onFocusCapture={() => (field.current = title)}>
            <NoteText
              ref={title}
              template="title"
              value={text.title}
              readOnly={readOnly}
              autofocus={false}
              onChange={value => edit.change({ title: value })}
              onBlur={() => void edit.flush()}
              onOpenLink={() => undefined}
            />
          </div>
        )}
        <div className="note-editor-text" onFocusCapture={() => (field.current = content)}>
          <NoteText
            ref={content}
            template="content"
            value={text.content}
            readOnly={readOnly}
            autofocus={false}
            onChange={value => edit.change({ content: value })}
            onBlur={() => void edit.flush()}
            onOpenLink={() => undefined}
          />
        </div>
        {!isDiary && (
          <ul className="template-options">
            {rows.map(row => (
              <li key={row.sheet}>
                <button type="button" disabled={readOnly} onClick={() => setSheet(row.sheet)}>
                  {row.icon}
                  <span>{row.name}</span>
                  <b>{row.value}</b>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {!readOnly && (
        <div className="template-add" role="group" aria-label="Añadir a la plantilla">
          <span aria-hidden>Añadir</span>
          {/* Sin quitar el foco del texto: en el móvil se cerraría el teclado. */}
          {[
            { name: 'Fecha', add: () => field.current.current?.insert('{{fecha}}') },
            { name: 'Hora', add: () => field.current.current?.insert('{{hora}}') },
            { name: 'Pregunta', add: () => setSheet('question') },
          ].map(({ name, add }) => (
            <button
              key={name}
              type="button"
              className="template-pill"
              onMouseDown={event => event.preventDefault()}
              onClick={add}
            >
              {name}
            </button>
          ))}
        </div>
      )}

      {sheet === 'name' && (
        <TextSheet
          title="Nombre de la plantilla"
          label="Nombre"
          value={text.name}
          maxLength={60}
          submit="Hecho"
          empty="Ponle un nombre"
          onDone={name => change({ name })}
          onClose={() => setSheet(null)}
        />
      )}
      {sheet === 'question' && (
        <TextSheet
          title="¿Qué te pregunto?"
          label="Pregunta"
          maxLength={60}
          placeholder="Con quién, destino, tema..."
          help="Al empezar una nota te lo pregunto y pongo la respuesta en este sitio."
          submit="Poner la pregunta"
          empty="Escribe la pregunta"
          onDone={question => {
            setSheet(null);
            // Las llaves cerrarían el hueco antes de tiempo.
            const asked = question.replace(/[{}]/g, '').trim();
            if (asked) field.current.current?.insert(`{{?${asked}}}`);
          }}
          onClose={() => setSheet(null)}
        />
      )}
      {sheet === 'folder' && (
        <FolderSheet
          value={text.folderId}
          onPick={folderId => change({ folderId })}
          onClose={() => setSheet(null)}
        />
      )}
      {sheet === 'reminder' && (
        <ReminderSheet
          value={text.reminder}
          onPick={reminder => change({ reminder })}
          onClose={() => setSheet(null)}
        />
      )}
      {sheet === 'repeat' && (
        <RepeatSheet
          value={text.repeat}
          onPick={repeat => change({ repeat })}
          onClose={() => setSheet(null)}
        />
      )}
    </div>
  );
}
