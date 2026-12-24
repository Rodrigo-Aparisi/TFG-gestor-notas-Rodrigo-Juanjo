import toast from 'react-hot-toast';
import { templateService } from './api';
import { tokenStore } from './tokenStore';
import type { NoteTemplate, TemplateText } from '../types';
import { getErrorCode, getFriendlyErrorMessage } from '../utils/errorMessages';

type Save = (template: NoteTemplate, text: TemplateText) => Promise<NoteTemplate>;

export interface EditView {
  template: NoteTemplate;
  text: TemplateText;
  /** `changed`: se cambió en otro sitio, y `theirs` es lo que hay. `gone`: se quitó en otro sitio. */
  state: 'saved' | 'waiting' | 'saving' | 'failed' | 'changed' | 'gone';
  error?: string;
  theirs?: NoteTemplate;
}

const DELAY = 800;

export const textOf = ({
  name,
  title,
  content,
  folderId,
  reminder,
  repeat,
}: TemplateText): TemplateText => ({ name, title, content, folderId, reminder, repeat });
const written = ({ name, title, content, folderId, reminder, repeat }: TemplateText) =>
  JSON.stringify([
    name,
    title,
    content,
    folderId,
    reminder && [reminder.days, reminder.time],
    repeat && [repeat.every, repeat.day, repeat.time],
  ]);

/**
 * Lo que se está cambiando de una plantilla. Vive fuera de la pantalla: si se cierra sin haber
 * podido guardar, al volver sigue ahí.
 */
export class TemplateEdit {
  view: EditView;
  private timer?: ReturnType<typeof setTimeout>;
  private running?: Promise<void>;
  private closed = false;
  private listeners = new Set<() => void>();
  /** Lo mandado sin saber si llegó: si el servidor lo tiene, el cambio de versión es el nuestro. */
  private sent = new Set<string>();

  constructor(
    readonly key: string,
    template: NoteTemplate,
    private save: Save
  ) {
    // La de serie aún no tiene id: se le pone ya para que un reintento no cree otra.
    this.view = {
      template: { ...template, id: template.id || crypto.randomUUID() },
      text: textOf(template),
      state: 'saved',
    };
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };
  get pending() {
    return this.view.state !== 'saved';
  }

  /** Hay una pantalla enseñándola. */
  open(save: Save) {
    this.save = save;
    this.closed = false;
    edits.set(this.key, this);
  }
  /** La pantalla se va: lo que falte se guarda ya. */
  leave() {
    if (!this.pending) return this.forget();
    void this.flush().then(() => {
      if (this.closed || this.listeners.size) return;
      if (!this.pending) return this.forget();
      toast.error(`No se ha podido guardar la plantilla ${this.view.text.name}. Ábrela para verlo`);
    });
  }

  change(patch: Partial<TemplateText>) {
    const { state } = this.view;
    this.set({
      text: { ...this.view.text, ...patch },
      ...(state !== 'changed' && state !== 'gone' && { state: 'waiting', error: undefined }),
    });
    this.wait();
  }

  /** Guarda lo que falte, en orden y con la versión que devuelve cada vez. */
  flush(): Promise<void> {
    clearTimeout(this.timer);
    this.running ??= this.run().finally(() => {
      this.running = undefined;
    });
    return this.running;
  }

  /** Ha llegado una más nueva y aquí no se ha escrito nada. */
  offer(template: NoteTemplate) {
    if (this.pending || template.version <= this.view.template.version) return;
    this.set({ template, text: textOf(template) });
  }

  /** Se cambió en otro sitio: se queda lo de aquí. */
  keepMine() {
    const { theirs, template } = this.view;
    this.set({
      template: theirs ?? { ...template, version: 0 },
      theirs: undefined,
      state: 'waiting',
    });
    return this.flush();
  }
  takeTheirs() {
    const { theirs } = this.view;
    if (!theirs) return;
    clearTimeout(this.timer);
    this.sent.clear();
    this.set({ template: theirs, text: textOf(theirs), theirs: undefined, state: 'saved' });
  }

  forget() {
    clearTimeout(this.timer);
    this.closed = true;
    if (edits.get(this.key) === this) edits.delete(this.key);
  }

  private set(patch: Partial<EditView>) {
    this.view = { ...this.view, ...patch };
    this.listeners.forEach(listener => listener());
  }
  private wait() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.flush(), DELAY);
  }

  private async run() {
    while (!this.closed && ['waiting', 'failed'].includes(this.view.state)) {
      const { template, text } = this.view;
      const mine = written(text);
      if (!this.sent.size && template.version && mine === written(template)) {
        this.set({ state: 'saved', error: undefined });
        return;
      }
      this.set({ state: 'saving', error: undefined });
      this.sent.add(mine);
      try {
        const saved = await this.save(template, text);
        this.sent.clear();
        this.set({
          template: saved,
          state: written(this.view.text) === mine ? 'saved' : 'waiting',
        });
      } catch (error) {
        if (this.closed) return;
        const code = getErrorCode(error);
        if (code === 'TEMPLATE_GONE') return this.set({ state: 'gone' });
        if (code !== 'TEMPLATE_CHANGED' || !(await this.compare())) return this.fail(error);
      }
    }
  }

  private fail(error: unknown) {
    this.set({
      state: 'failed',
      error: getFriendlyErrorMessage(error, 'No se ha podido guardar'),
    });
  }

  /** Mira lo que hay en el servidor. Devuelve `false` si no se pudo. */
  private async compare(): Promise<boolean> {
    const { template } = this.view;
    try {
      const { templates } = await templateService.list();
      const theirs = templates.find(
        ({ id, isDiary }) => id === template.id || (template.isDiary && isDiary)
      );
      if (!theirs) this.set({ state: 'gone' });
      else if (this.sent.has(written(theirs))) {
        // Aquel guardado sí llegó; lo que se perdió fue la respuesta.
        this.sent.clear();
        this.set({ template: theirs, state: 'waiting' });
      } else this.set({ theirs, state: 'changed' });
      return true;
    } catch {
      return false;
    }
  }
}

const edits = new Map<string, TemplateEdit>();
tokenStore.subscribeClose(() => Array.from(edits.values()).forEach(edit => edit.forget()));
const unsaved = () => Array.from(edits.values()).filter(edit => edit.pending);
window.addEventListener('beforeunload', event => {
  if (unsaved().length) event.preventDefault();
});
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') unsaved().forEach(edit => void edit.flush());
});

export const templateEdits = {
  get: (key: string, template: NoteTemplate, save: Save) =>
    edits.get(key) ?? new TemplateEdit(key, template, save),
  /** Si tiene algo que aún no está en la cuenta, cómo está. */
  unsaved: (key: string): EditView | undefined => {
    const edit = edits.get(key);
    return edit?.pending ? edit.view : undefined;
  },
};
