import { useLocation, useNavigate } from 'react-router-dom';
import { useFolders } from '../contexts/FoldersContext';
import { draftStore, newNoteId } from '../services/draftStore';
import { newNote } from '../services/newNote';
import { push } from '../services/push';
import type { Group, NoteReminder, TemplateText } from '../types';
import { blankNote } from '../utils/blankNote';
import { choosableFolders } from '../utils/folders';
import { noteTitle } from '../utils/noteTitle';
import { fillTemplate, reminderDate, startedTitle } from '../utils/templates';
import { startIn } from './useNoteFolders';

export type Answers = Record<string, string>;

/** La carpeta de una plantilla, si sigue existiendo. */
export const folderOf = ({ folderId }: TemplateText, groups: Group[]) =>
  choosableFolders(groups).find(({ id }) => id === String(folderId));

/** Los textos de la nota que sale de una plantilla. */
export const filled = ({ title, content }: TemplateText, answers: Answers, now: Date) => ({
  title: startedTitle(title, answers, now),
  content: fillTemplate(content, { now, answers }),
});

function reminderFor(
  template: TemplateText,
  text: { title: string; content: string },
  now: Date
): NoteReminder | undefined {
  const date = template.reminder && reminderDate(template.reminder, now);
  // "El mismo día, 18:00" empezada por la noche: esa hora ya ha pasado.
  if (!date || date <= now) return undefined;
  return {
    title: noteTitle(text).slice(0, 200),
    dateTime: date.toISOString(),
    hasTime: true,
    ...(push.state().account?.devices.length
      ? { sendEmail: true, sendPush: true, noticeBefore: 0 }
      : { sendEmail: false }),
  };
}

/** Rellena una nota nueva que aún no se ha guardado con lo que dice una plantilla. */
export function fillNewNote(
  newId: string,
  template: TemplateText,
  answers: Answers,
  groups: Group[],
  now = new Date()
) {
  const text = filled(template, answers, now);
  const folder = folderOf(template, groups);
  if (folder) startIn(newId, folder.id);
  const reminder = reminderFor(template, text, now);
  if (reminder) newNote.starts(newId, { reminder });
  const note = blankNote(newId);
  draftStore.set(note, `notes:${newId}`, 'title', text.title);
  draftStore.set(note, `notes:${newId}`, 'content', text.content);
}

/** Empieza una nota con una plantilla y la abre. Se guarda al abrirse. */
export function useStartNote() {
  const navigate = useNavigate();
  const location = useLocation();
  const { groups } = useFolders();
  return (template: TemplateText, answers: Answers, replace = false) => {
    const newId = newNoteId();
    // Sin carpeta en la plantilla, en ninguna: no en la que estuviera a la vista.
    startIn(newId, null);
    fillNewNote(newId, template, answers, groups);
    navigate(
      { pathname: '/notes', search: `?${new URLSearchParams({ note: newId })}` },
      replace
        ? { replace }
        : // Con otra nota abierta, la nueva ocupa su sitio: al cerrar no se vuelve a la de antes.
          location.pathname === '/notes' && new URLSearchParams(location.search).has('note')
          ? { replace: true, state: location.state as unknown }
          : { state: { openedNote: true } }
    );
  };
}
