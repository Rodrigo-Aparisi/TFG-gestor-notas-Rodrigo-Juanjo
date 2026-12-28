import { useState } from 'react';
import toast from 'react-hot-toast';
import { FaStickyNote } from 'react-icons/fa';
import { useTemplates } from '../../contexts/TemplatesContext';
import { useOffline, useWhyNot } from '../../hooks/usePhone';
import { getFriendlyErrorMessage } from '../../utils/errorMessages';
import { clip, nameLinks, withoutImages } from '../../utils/noteMarkdown';
import { noteTitle } from '../../utils/noteTitle';
import { asTemplate } from '../../utils/templates';
import { TextSheet } from './sheets';

const NAME = 60;

/** Guarda una copia de la nota como plantilla: sin sus imágenes y con las casillas sin marcar. */
export function SaveAsTemplate({
  note,
  onClose,
}: {
  note: { title: string; content: string };
  onClose: () => void;
}) {
  const { save } = useTemplates();
  const offline = useOffline();
  const whyNot = useWhyNot('Para guardarla hace falta conexión.');
  const [busy, setBusy] = useState(false);
  const title = note.title.trim();
  const content = asTemplate(withoutImages(note.content));
  const lines = clip(nameLinks(content).trim(), 600).replace(/^(\s*)[-*+] \[ \] ?/gm, '$1☐ ');

  const create = async (name: string) => {
    if (busy) return;
    setBusy(true);
    const text = { name, title, content, folderId: null, reminder: null, repeat: null };
    try {
      await save({ ...text, id: '', isDiary: false, version: 0 }, text);
      toast.success(`Guardada la plantilla ${name}`);
      onClose();
    } catch (error) {
      toast.error(getFriendlyErrorMessage(error, 'No se ha podido crear la plantilla'));
      setBusy(false);
    }
  };
  return (
    <TextSheet
      title="Guardar como plantilla"
      help="La nota se queda como está. La plantilla sale con las casillas sin marcar."
      label="Nombre"
      value={Array.from(noteTitle(note)).slice(0, NAME).join('').trim()}
      maxLength={NAME}
      submit="Guardar"
      disabled={busy || offline}
      empty="Ponle un nombre."
      onDone={name => void create(name)}
      onClose={onClose}
    >
      <div className="template-preview">
        <FaStickyNote aria-hidden />
        <div>
          {title && <strong>{title}</strong>}
          <p className="template-lines">{lines}</p>
        </div>
      </div>
      {offline && <p className="quiet-text">{whyNot}</p>}
    </TextSheet>
  );
}
