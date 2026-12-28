import { useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import { FaBookOpen, FaCalendarDay, FaPlus, FaRedo, FaStickyNote } from 'react-icons/fa';
import { HolesSheet } from '../components/Templates/HolesSheet';
import { TemplateEditor } from '../components/Templates/TemplateEditor';
import { useFolders } from '../contexts/FoldersContext';
import { useTemplates } from '../contexts/TemplatesContext';
import { useOffline, useWhyNot } from '../hooks/usePhone';
import { folderOf, useStartNote } from '../hooks/useStartNote';
import { templateEdits } from '../services/templateEdits';
import type { NoteTemplate, TemplateText } from '../types';
import { getFriendlyErrorMessage } from '../utils/errorMessages';
import { diaryTemplate, questionsOf, repeatText, SAMPLES } from '../utils/templates';
import '../styles/phone.css';
import '../styles/templates.css';

/** La de la nota del día puede no tener id todavía. */
const DIARY = 'diario';

const EMPTY: TemplateText = {
  name: 'Sin nombre',
  title: '',
  content: '',
  folderId: null,
  reminder: null,
  repeat: null,
};

function TemplateList({ templates }: { templates: NoteTemplate[] }) {
  const { save } = useTemplates();
  const { groups } = useFolders();
  const navigate = useNavigate();
  const offline = useOffline();
  const whyNot = useWhyNot('Sin conexión puedes usar tus plantillas, pero no cambiarlas.');
  const start = useStartNote();
  const [asking, setAsking] = useState<NoteTemplate | null>(null);
  const [busy, setBusy] = useState(false);

  const create = async (text: TemplateText, then: (created: NoteTemplate) => void) => {
    setBusy(true);
    try {
      then(await save({ ...text, id: '', isDiary: false, version: 0 }, text));
    } catch (error) {
      toast.error(getFriendlyErrorMessage(error, 'No se ha podido crear la plantilla'));
    } finally {
      setBusy(false);
    }
  };
  const detail = (template: NoteTemplate) => {
    const questions = questionsOf(template).length;
    return [
      folderOf(template, groups)?.name ?? 'Sin carpeta',
      questions && `${questions} ${questions === 1 ? 'pregunta' : 'preguntas'}`,
      template.repeat && repeatText(template.repeat),
    ]
      .filter(Boolean)
      .join(' · ');
  };
  const own = templates.filter(({ isDiary }) => !isDiary);
  const samples = SAMPLES.filter(({ name }) => !own.some(template => template.name === name));

  return (
    <main className="phone-page">
      <div className="template-heading">
        <h1>Plantillas</h1>
        <button
          type="button"
          className="template-action"
          disabled={busy || offline}
          onClick={() =>
            void create(EMPTY, ({ id }) =>
              navigate(`/templates/${id}`, { state: { naming: true } })
            )
          }
        >
          <FaPlus aria-hidden />
          Nueva
        </button>
      </div>
      {offline && <p className="quiet-text">{whyNot}</p>}
      <ul className="template-list">
        {own.map(template => (
          <li key={template.id}>
            <Link to={`/templates/${template.id}`}>
              <span className="template-icon">
                {template.repeat ? <FaRedo aria-hidden /> : <FaStickyNote aria-hidden />}
              </span>
              <span>
                {template.name}
                <small>
                  {templateEdits.unsaved(template.id) ? 'Sin guardar · ' : ''}
                  {detail(template)}
                </small>
              </span>
            </Link>
            <button
              type="button"
              className="template-action"
              aria-label={`Empezar una nota con ${template.name}`}
              onClick={() =>
                questionsOf(template).length ? setAsking(template) : start(template, {})
              }
            >
              Empezar
            </button>
          </li>
        ))}
        <li>
          <Link to={`/templates/${DIARY}`}>
            <span className="template-icon">
              <FaCalendarDay aria-hidden />
            </span>
            <span>
              {diaryTemplate(templates).name}
              <small>
                {templateEdits.unsaved(DIARY) ? 'Sin guardar · ' : ''}La usa la nota del día
              </small>
            </span>
          </Link>
        </li>
      </ul>
      {!!samples.length && (
        <>
          <h2 className="template-more">Otras que puedes añadir</h2>
          <ul className="template-list">
            {samples.map(({ about, ...text }) => (
              <li key={text.name}>
                <div>
                  <span className="template-icon quiet">
                    <FaBookOpen aria-hidden />
                  </span>
                  <span>
                    {text.name}
                    <small>{about}</small>
                  </span>
                </div>
                <button
                  type="button"
                  className="template-action"
                  aria-label={`Añadir ${text.name}`}
                  disabled={busy || offline}
                  onClick={() =>
                    void create(text, () => toast.success('Añadida. Cámbiala como quieras'))
                  }
                >
                  Añadir
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      {asking && (
        <HolesSheet
          template={asking}
          onDone={answers => start(asking, answers)}
          onClose={() => setAsking(null)}
        />
      )}
    </main>
  );
}

/** Tus plantillas, y una abierta. */
export default function Templates() {
  const { id } = useParams();
  const { key, state } = useLocation() as {
    key: string;
    state: { naming?: boolean; from?: string } | null;
  };
  const navigate = useNavigate();
  const { templates, failed, reload } = useTemplates();

  if (!templates) {
    return (
      <main className="phone-page">
        <h1>Plantillas</h1>
        {failed ? (
          <div role="alert" className="template-warning">
            <p>No se han podido cargar tus plantillas.</p>
            <button type="button" onClick={() => void reload()}>
              Reintentar
            </button>
          </div>
        ) : (
          <p role="status">Cargando...</p>
        )}
      </main>
    );
  }
  if (!id) return <TemplateList templates={templates} />;

  const open =
    id === DIARY
      ? diaryTemplate(templates)
      : (templates.find(template => template.id === id) ?? templateEdits.unsaved(id)?.template);
  if (!open) {
    return (
      <main className="phone-page">
        <h1>Esta plantilla ya no está</h1>
        <Link to="/templates">Volver a las plantillas</Link>
      </main>
    );
  }
  return (
    <main className="day-page">
      <TemplateEditor
        key={id}
        editKey={id}
        template={open}
        naming={!!state?.naming}
        backLabel={state?.from === 'day' ? 'Volver' : 'Volver a las plantillas'}
        onBack={() =>
          key === 'default' ? navigate('/templates', { replace: true }) : navigate(-1)
        }
      />
    </main>
  );
}
