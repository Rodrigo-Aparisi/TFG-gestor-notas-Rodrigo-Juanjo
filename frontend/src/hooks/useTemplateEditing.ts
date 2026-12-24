import { useEffect, useState, useSyncExternalStore } from 'react';
import { useBackOnline } from './usePhone';
import { useTemplates } from '../contexts/TemplatesContext';
import { templateEdits } from '../services/templateEdits';
import type { NoteTemplate } from '../types';

/** Lo que se escribe en una plantilla, que se guarda solo. */
export function useTemplateEditing(key: string, template: NoteTemplate) {
  const { save } = useTemplates();
  const [edit] = useState(() => templateEdits.get(key, template, save));
  const view = useSyncExternalStore(edit.subscribe, () => edit.view);
  useEffect(() => {
    edit.open(save);
  }, [edit, save]);
  useEffect(() => () => edit.leave(), [edit]);
  useEffect(() => edit.offer(template), [edit, template]);
  useBackOnline(() => void edit.flush());
  return { edit, ...view };
}
