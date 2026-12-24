import { ReactNode, useState } from 'react';
import { Link } from 'react-router-dom';
import toast from 'react-hot-toast';
import { FaRedo, FaStickyNote } from 'react-icons/fa';
import { useTemplates } from '../../contexts/TemplatesContext';
import { filled, type Answers } from '../../hooks/useStartNote';
import type { NoteTemplate } from '../../types';
import { questionsOf } from '../../utils/templates';
import Dialog from '../Dialog';
import { HolesSheet } from './HolesSheet';
import { Choices, type Choice } from './sheets';

/** Lo que cabe en una nota. */
const CONTENT = 50_000;

const iconOf = ({ repeat }: NoteTemplate) =>
  repeat ? <FaRedo aria-hidden /> : <FaStickyNote aria-hidden />;

/** Las que se eligen a mano. La de cada día no: sale sola en Hoy. */
function useChoosable() {
  const { templates, failed } = useTemplates();
  return { templates: templates?.filter(({ isDiary }) => !isDiary), failed };
}

interface StartSheetProps {
  title: string;
  help?: string;
  /** Lo que se puede elegir además de las plantillas, delante de ellas. */
  extras?: Choice[];
  /** Va al final de una nota que ya existe: solo cuenta el texto. */
  adding?: boolean;
  onStart: (template: NoteTemplate, answers: Answers) => void;
  onClose: () => void;
}

/** Elegir una plantilla y, si pregunta algo, contestarlo. */
export function StartSheet({
  title,
  help,
  extras = [],
  adding = false,
  onStart,
  onClose,
}: StartSheetProps) {
  const { templates: all, failed } = useChoosable();
  const [asking, setAsking] = useState<NoteTemplate>();
  // Una que solo pone título no añade nada a una nota que ya existe.
  const templates = adding ? all?.filter(({ content }) => content.trim()) : all;

  if (asking)
    return (
      <HolesSheet
        template={asking}
        adding={adding}
        onDone={answers => onStart(asking, answers)}
        onClose={onClose}
      />
    );
  const pick = (template: NoteTemplate) => {
    const asks = questionsOf(adding ? { title: '', content: template.content } : template);
    if (asks.length) setAsking(template);
    else onStart(template, {});
  };
  return (
    <Dialog sheet title={title} onClose={onClose}>
      {help && <p className="quiet-text">{help}</p>}
      <Choices
        items={[
          ...extras,
          ...(templates ?? []).map(template => ({
            key: template.id,
            label: template.name,
            icon: iconOf(template),
            onPick: () => pick(template),
          })),
        ]}
      />
      {!templates && (
        <p className="quiet-text" role="status">
          {failed ? 'No se han podido cargar tus plantillas.' : 'Cargando tus plantillas...'}
        </p>
      )}
      {templates?.length === 0 && (
        <p className="quiet-text">
          Aún no tienes plantillas.{' '}
          <Link to="/templates" onClick={onClose}>
            Crear una
          </Link>
        </p>
      )}
    </Dialog>
  );
}

/** Pone una plantilla al final de una nota. En una vacía, es todo su texto. */
export function AddTemplate({
  content,
  title,
  onAdd,
  onClose,
}: {
  content: string;
  title: string;
  onAdd: (content: string) => void;
  onClose: () => void;
}) {
  return (
    <StartSheet
      adding
      title={title}
      help="Se pone al final. Lo que ya has escrito no se toca."
      onStart={(template, answers) => {
        onClose();
        const text = filled(template, answers, new Date()).content;
        const gap = content.endsWith('\n\n') ? '' : content.endsWith('\n') ? '\n' : '\n\n';
        const whole = content.trim() ? content + gap + text : text;
        if (whole.length > CONTENT) {
          toast.error('No cabe: una nota puede tener hasta 50.000 caracteres.');
          return;
        }
        onAdd(whole);
        toast.success(`Añadida ${template.name}`);
      }}
      onClose={onClose}
    />
  );
}

/** Las plantillas al pie de una nota nueva, hasta que se escribe algo. */
export function StartStrip({
  onStart,
}: {
  onStart: (template: NoteTemplate, answers: Answers) => void;
}): ReactNode {
  const { templates } = useChoosable();
  const [asking, setAsking] = useState<NoteTemplate>();
  if (!templates?.length) return null;
  return (
    <div className="template-strip" role="group" aria-label="Empezar con una plantilla">
      <span>Empezar con</span>
      <div className="template-pills">
        {templates.map(template => (
          <button
            key={template.id}
            type="button"
            className="template-pill"
            onClick={() =>
              questionsOf(template).length ? setAsking(template) : onStart(template, {})
            }
          >
            {iconOf(template)}
            {template.name}
          </button>
        ))}
        <Link to="/templates" className="template-pill">
          Ver todas
        </Link>
      </div>
      {asking && (
        <HolesSheet
          template={asking}
          onDone={answers => onStart(asking, answers)}
          onClose={() => setAsking(undefined)}
        />
      )}
    </div>
  );
}
