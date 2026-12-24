import { useId, useState } from 'react';
import { FaStickyNote } from 'react-icons/fa';
import { useFolders } from '../../contexts/FoldersContext';
import { filled, folderOf, type Answers } from '../../hooks/useStartNote';
import type { TemplateText } from '../../types';
import { noteTitle } from '../../utils/noteTitle';
import { questionsOf, reminderDate, reminderText } from '../../utils/templates';
import Dialog from '../Dialog';
import '../../styles/templates.css';

/** "En Clase, recordatorio al día siguiente, 9:00". */
function Where({ template, now }: { template: TemplateText; now: Date }) {
  const { groups } = useFolders();
  const { reminder } = template;
  const late = reminder && reminderDate(reminder, now) <= now;
  const text = reminder && reminderText(reminder);
  const parts = [
    `En ${folderOf(template, groups)?.name ?? 'Todas las notas'}`,
    text &&
      (late
        ? 'sin recordatorio porque esa hora ya ha pasado'
        : `recordatorio ${text.charAt(0).toLowerCase()}${text.slice(1)}`),
  ];
  return <p>{parts.filter(Boolean).join(', ')}</p>;
}

/** Lo que pregunta una plantilla antes de ponerla. Todo se puede dejar en blanco. */
export function HolesSheet({
  template,
  adding = false,
  onDone,
  onClose,
}: {
  template: TemplateText;
  /** Va al final de una nota que ya existe: solo cuenta el texto. */
  adding?: boolean;
  onDone: (answers: Answers) => void;
  onClose: () => void;
}) {
  const id = useId();
  const [now] = useState(() => new Date());
  const [answers, setAnswers] = useState<Answers>({});
  const questions = questionsOf(adding ? { title: '', content: template.content } : template);
  return (
    <Dialog sheet title={template.name} onClose={onClose}>
      <form
        className="template-form"
        onSubmit={event => {
          event.preventDefault();
          onDone(answers);
        }}
      >
        {questions.map((question, index) => (
          <div key={question}>
            <label htmlFor={`${id}-${index}`}>{question}</label>
            <input
              id={`${id}-${index}`}
              data-autofocus={index === 0 ? '' : undefined}
              autoComplete="off"
              maxLength={200}
              value={answers[question] ?? ''}
              onChange={event => setAnswers({ ...answers, [question]: event.target.value })}
            />
          </div>
        ))}
        {!adding && (
          <div className="template-preview">
            <FaStickyNote aria-hidden />
            <div>
              <strong>{noteTitle(filled(template, answers, now))}</strong>
              <Where template={template} now={now} />
            </div>
          </div>
        )}
        <button type="submit" className="btn-primary">
          {adding ? 'Añadir' : 'Empezar'}
        </button>
        <button type="button" onClick={onClose}>
          Cancelar
        </button>
      </form>
    </Dialog>
  );
}
