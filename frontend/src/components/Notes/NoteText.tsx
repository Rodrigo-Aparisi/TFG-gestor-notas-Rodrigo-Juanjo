import { forwardRef, useImperativeHandle, useLayoutEffect, useMemo, useRef } from 'react';
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
import {
  Annotation,
  Compartment,
  EditorState,
  Facet,
  Prec,
  Range,
  StateCommand,
  StateEffect,
  Transaction,
} from '@codemirror/state';
import {
  Decoration,
  DecorationSet,
  EditorView,
  keymap,
  placeholder,
  ViewPlugin,
  ViewUpdate,
  WidgetType,
} from '@codemirror/view';
import { useNoteLinks } from '../../hooks/useNoteLinks';
import { usePeople } from '../../hooks/usePeople';
import { NoteLink, readLink } from '../../services/noteLinks';
import { Person, readPerson } from '../../services/people';
import { phone } from '../../services/offline/phone';
import { loadMediaImage } from '../../utils/loadMediaImage';
import {
  emphasis,
  imagesIn,
  linksIn,
  linkTo,
  parseLine,
  peopleIn,
  plain,
} from '../../utils/noteMarkdown';
import {
  asksPerson,
  assignTask,
  continueList,
  leaveList,
  ListKind,
  nextHeading,
  personOfLine,
  TextEdit,
  toggleList,
  toggleMark,
  toggleTask,
} from '../../utils/noteList';
import { holesIn } from '../../utils/templates';
import { personClass, personText } from './personLook';
import '../../styles/noteLinks.css';
import '../../styles/noteHints.css';

export interface NoteTextHandle {
  focus: () => void;
  list: (kind: ListKind) => void;
  heading: () => void;
  bold: () => void;
  /** Enlaza otra nota donde está el cursor. Si se acaba de escribir `[[`, ocupa su sitio. */
  link: (id: string) => void;
  /** Dice quién hace la tarea donde está el cursor; `null`, nadie. */
  person: (id: string | null, due?: string | null) => void;
  /** Quién la hace ahora. */
  assigned: () => { id: string; due: string | null } | null;
  /** Pone un texto donde está el cursor. */
  insert: (text: string) => void;
}

interface NoteTextProps {
  value: string;
  onChange: (value: string) => void;
  onBlur: () => void;
  readOnly: boolean;
  /** Si al abrirse la nota el cursor empieza aquí. */
  autofocus: boolean;
  /** Las imágenes de la nota: las que tienen sitio en el texto se ven en él. */
  images?: { id: string; url: string }[];
  /** Quien la comparte no enseña sus imágenes: las del texto faltan por eso, no por quitadas. */
  imagesHidden?: boolean;
  onOpenLink: (id: string) => void;
  /** Se ha escrito `[[`: quien escribe quiere enlazar una nota. */
  onWantLink?: () => void;
  /** Se ha escrito `@` en una casilla: quien escribe quiere decir quién la hace. */
  onWantPerson?: () => void;
  /** Es de una plantilla: sus huecos se ven por su nombre. El título es una sola línea sin formato. */
  template?: 'title' | 'content';
}

/** Líneas más largas que esto se enseñan sin negrita ni cursiva, para no frenar la escritura. */
const LONG_LINE = 20_000;
/** El texto llega de fuera: no lo ha escrito nadie aquí. */
const fromOutside = Annotation.define<boolean>();
/** Ha cambiado el nombre o el estado de alguna nota enlazada, o el de alguna persona. */
const linksChanged = StateEffect.define<null>();
const openLink = Facet.define<(id: string) => void>();
/** De id a dirección. */
const pictures = Facet.define<ReadonlyMap<string, string>>();
/** Lo que se dice donde va una imagen que no ha llegado con la nota. */
const missingPicture = Facet.define<string>();
const templatePart = Facet.define<'title' | 'content'>();

type Editing = (text: string, from: number, to: number) => TextEdit | null;
const command =
  (edit: Editing): StateCommand =>
  ({ state, dispatch }) => {
    if (state.readOnly) return false;
    const { from, to } = state.selection.main;
    const done = edit(state.doc.toString(), from, to);
    if (!done) return false;
    dispatch(
      state.update({
        changes: { from: done.from, to: done.to, insert: done.insert },
        selection: { anchor: done.select[0], head: done.select[1] },
        scrollIntoView: true,
        userEvent: 'input',
      })
    );
    return true;
  };
const onlyCursor =
  (edit: (text: string, at: number) => TextEdit | null): Editing =>
  (text, from, to) =>
    from === to ? edit(text, from) : null;

class Bullet extends WidgetType {
  eq() {
    return true;
  }
  toDOM() {
    const mark = document.createElement('span');
    mark.className = 'note-bullet';
    mark.textContent = '•';
    return mark;
  }
}

class Checkbox extends WidgetType {
  constructor(
    readonly checked: boolean,
    readonly label: string,
    readonly readOnly: boolean
  ) {
    super();
  }
  eq(other: Checkbox) {
    return (
      other.checked === this.checked &&
      other.label === this.label &&
      other.readOnly === this.readOnly
    );
  }
  toDOM(view: EditorView) {
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.className = 'note-task';
    box.checked = this.checked;
    box.disabled = this.readOnly;
    box.setAttribute('aria-label', this.label || 'Casilla');
    // Tocar una casilla no debe mover el cursor ni sacar el teclado.
    box.addEventListener('mousedown', event => event.preventDefault());
    box.addEventListener('click', event => {
      event.preventDefault();
      if (view.state.readOnly) return;
      const done = toggleTask(view.state.doc.toString(), view.posAtDOM(box));
      if (done)
        view.dispatch({
          changes: { from: done.from, to: done.to, insert: done.insert },
          userEvent: 'input',
        });
    });
    return box;
  }
}

class LinkName extends WidgetType {
  constructor(readonly link: NoteLink) {
    super();
  }
  eq({ link }: LinkName) {
    const { id, state, text } = this.link;
    return link.id === id && link.state === state && link.text === text;
  }
  toDOM(view: EditorView) {
    const { id, state, text } = this.link;
    const name = document.createElement(state === 'own' ? 'button' : 'span');
    name.className = `note-link ${state}`;
    name.textContent = text;
    if (name instanceof HTMLButtonElement) {
      name.type = 'button';
      name.setAttribute('aria-label', `Abrir nota: ${text}`);
      // Tocar un enlace no debe mover el cursor ni sacar el teclado.
      name.addEventListener('mousedown', event => event.preventDefault());
      name.addEventListener('click', () => view.state.facet(openLink)[0]?.(id));
    }
    return name;
  }
}

class Hole extends WidgetType {
  constructor(readonly name: string) {
    super();
  }
  eq({ name }: Hole) {
    return name === this.name;
  }
  toDOM() {
    const chip = document.createElement('span');
    chip.className = 'note-hole';
    chip.textContent = this.name;
    return chip;
  }
}

class Picture extends WidgetType {
  constructor(
    readonly url: string | undefined,
    readonly missing: string,
    readonly readOnly: boolean
  ) {
    super();
  }
  eq({ url, missing, readOnly }: Picture) {
    return url === this.url && missing === this.missing && readOnly === this.readOnly;
  }
  toDOM(view: EditorView) {
    const place = document.createElement('span');
    place.className = 'note-picture';
    const say = (words: string) => {
      const name = document.createElement('span');
      name.className = 'note-picture-name';
      name.textContent = words;
      place.prepend(name);
    };
    if (this.url) {
      const image = document.createElement('img');
      image.alt = 'Imagen';
      place.append(image);
      const showing = new AbortController();
      loading.set(place, showing);
      void loadMediaImage(image, this.url, showing.signal).then(shown => {
        if (showing.signal.aborted) return;
        if (!shown) {
          image.remove();
          say(
            phone.offline() ? 'La foto se verá con conexión' : 'No se ha podido cargar la imagen'
          );
        }
        view.requestMeasure();
      });
    } else say(this.missing);
    if (!this.readOnly) {
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'note-picture-remove';
      remove.title = 'Quitar del texto';
      remove.setAttribute('aria-label', 'Quitar la imagen del texto');
      remove.textContent = '×';
      remove.addEventListener('mousedown', event => event.preventDefault());
      remove.addEventListener('click', () => {
        if (view.state.readOnly) return;
        const from = view.posAtDOM(place);
        const line = view.state.doc.lineAt(from);
        const mark = imagesIn(line.text).find(found => line.from + found.from === from);
        if (mark)
          view.dispatch({ changes: { from, to: line.from + mark.to }, userEvent: 'delete' });
      });
      place.append(remove);
    }
    return place;
  }
  destroy(place: HTMLElement) {
    loading.get(place)?.abort();
  }
}
/** Lo que corta la carga de cada imagen cuando deja de estar a la vista. */
const loading = new WeakMap<HTMLElement, AbortController>();

const hidden = Decoration.replace({});
const bullet = Decoration.replace({ widget: new Bullet() });
class PersonName extends WidgetType {
  /** Con el texto ya hecho: "mañana" deja de serlo aunque la marca no cambie. */
  readonly text: string;
  constructor(readonly person: Person & { due: string | null }) {
    super();
    this.text = personText(person);
  }
  eq({ person, text }: PersonName) {
    return text === this.text && person.known === this.person.known;
  }
  toDOM() {
    const name = document.createElement('span');
    name.className = personClass(this.person);
    name.textContent = this.text;
    return name;
  }
}

const lineLook = (className: string) => Decoration.line({ class: className });
const looks = {
  heading: [1, 2, 3].map(level => lineLook(`note-heading note-heading-${level}`)),
  item: lineLook('note-item'),
  done: Decoration.mark({ class: 'note-done' }),
  // Una casilla o un apartado sin nada dicen para qué son. Es dibujo: no entra en el texto.
  emptyTask: Decoration.line({ class: 'note-hint', attributes: { 'data-hint': 'Una tarea' } }),
  emptyPart: Decoration.line({ class: 'note-hint', attributes: { 'data-hint': 'Escribe aquí' } }),
  strong: Decoration.mark({ tagName: 'strong' }),
  em: Decoration.mark({ tagName: 'em' }),
};

/** Cómo se ve el texto: las marcas se esconden, salvo las del sitio donde está el cursor. */
function decorate(view: EditorView): { all: DecorationSet; marks: DecorationSet } {
  const { state } = view;
  const all: Range<Decoration>[] = [];
  const marks: Range<Decoration>[] = [];
  const touched = (from: number, to: number) =>
    view.hasFocus && state.selection.ranges.some(range => range.from <= to && range.to >= from);
  const mark = (range: Range<Decoration>) => {
    all.push(range);
    marks.push(range);
  };
  const part = state.facet(templatePart)[0];
  // Las pistas son para quien va a escribir una nota: al poner el cursor se quitan.
  const hints = !part && !state.readOnly;
  // Un apartado sigue sin nada si hasta el título siguiente (o el final) solo hay líneas vacías.
  // Mira como mucho 200 líneas: una nota con miles de líneas vacías no se repasa entera al escribir.
  const emptyPart = (number: number) => {
    const last = Math.min(state.doc.lines, number + 200);
    for (let at = number; at <= last; at++) {
      const text = state.doc.line(at).text;
      if (text.trim()) return parseLine(text).kind === 'heading';
    }
    return true;
  };
  let done = -1;
  for (const visible of view.visibleRanges) {
    for (let at = visible.from; at <= visible.to; ) {
      const line = state.doc.lineAt(at);
      at = line.to + 1;
      if (line.from <= done) continue;
      done = line.from;
      if (part)
        for (const { from, to, name } of holesIn(line.text))
          mark(
            Decoration.replace({ widget: new Hole(name) }).range(line.from + from, line.from + to)
          );
      if (part === 'title') continue;
      const { kind, prefix, indent, text, level = 1, checked } = parseLine(line.text);
      const start = line.from + prefix.length;
      if (hints && !touched(line.from, line.to)) {
        if (kind === 'task' && !text.trim()) all.push(looks.emptyTask.range(line.from));
        // La línea vacía de debajo de un título, si el apartado sigue sin nada.
        const above = line.number > 1 && !line.text && state.doc.line(line.number - 1).text;
        if (above && parseLine(above).kind === 'heading' && emptyPart(line.number + 1))
          all.push(looks.emptyPart.range(line.from));
      }
      if (kind === 'heading') {
        all.push(looks.heading[level - 1].range(line.from));
        if (!touched(line.from, line.to)) all.push(hidden.range(line.from, start));
      } else if (kind !== 'text') {
        all.push(looks.item.range(line.from));
        if (checked && text) all.push(looks.done.range(start, line.to));
        const box = line.from + indent.length;
        // El espacio de detrás se queda: es donde se pone el cursor.
        const end = box + prefix.slice(indent.length).trimEnd().length;
        if (kind === 'bullet') mark(bullet.range(box, end));
        if (kind === 'task')
          mark(
            Decoration.replace({
              widget: new Checkbox(!!checked, plain(text).slice(0, 200), state.readOnly),
            }).range(box, end)
          );
      }
      for (const { from, to, id } of linksIn(line.text))
        mark(
          Decoration.replace({ widget: new LinkName(readLink(id)) }).range(
            line.from + from,
            line.from + to
          )
        );
      for (const { from, to, id, due } of peopleIn(line.text))
        mark(
          Decoration.replace({ widget: new PersonName({ ...readPerson(id), due }) }).range(
            line.from + from,
            line.from + to
          )
        );
      for (const { from, to, id } of imagesIn(line.text))
        mark(
          Decoration.replace({
            widget: new Picture(
              state.facet(pictures)[0]?.get(id),
              state.facet(missingPicture)[0],
              state.readOnly
            ),
          }).range(line.from + from, line.from + to)
        );
      if (text.length > LONG_LINE) continue;
      for (const { from, to, size } of emphasis(text)) {
        const [left, right] = [start + from, start + to];
        if (to - from > size * 2)
          all.push((size === 2 ? looks.strong : looks.em).range(left + size, right - size));
        if (touched(left, right)) continue;
        all.push(hidden.range(left, left + size), hidden.range(right - size, right));
      }
    }
  }
  return { all: Decoration.set(all, true), marks: Decoration.set(marks, true) };
}

const look = ViewPlugin.fromClass(
  class {
    shown: ReturnType<typeof decorate>;
    late = false;
    constructor(view: EditorView) {
      this.shown = decorate(view);
    }
    update(update: ViewUpdate) {
      const { docChanged, selectionSet, viewportChanged, focusChanged, view, changes } = update;
      const modeChanged =
        update.startState.readOnly !== update.state.readOnly ||
        update.startState.facet(pictures) !== update.state.facet(pictures) ||
        update.startState.facet(missingPicture)[0] !== update.state.facet(missingPicture)[0];
      const renamed = update.transactions.some(({ effects }) =>
        effects.some(effect => effect.is(linksChanged))
      );
      const moved = docChanged || selectionSet || viewportChanged || focusChanged;
      if (!(moved || modeChanged || renamed || this.late)) return;
      // A medio componer (teclado del móvil, acentos) solo se mueve lo que había: cambiarlo cortaría la palabra.
      this.late = view.composing;
      this.shown = view.composing
        ? { all: this.shown.all.map(changes), marks: this.shown.marks.map(changes) }
        : decorate(view);
    }
  },
  {
    decorations: plugin => plugin.shown.all,
    provide: plugin =>
      EditorView.atomicRanges.of(view => view.plugin(plugin)?.shown.marks ?? Decoration.none),
  }
);

const mode = (
  readOnly: boolean,
  autofocus: boolean,
  shown: ReadonlyMap<string, string>,
  hidden: boolean,
  part?: 'title' | 'content'
) => [
  pictures.of(shown),
  missingPicture.of(hidden ? 'Imagen no compartida' : 'Imagen quitada'),
  EditorState.readOnly.of(readOnly),
  EditorView.editable.of(!readOnly),
  placeholder(readOnly ? '' : part === 'title' ? 'Título' : 'Escribe aquí'),
  EditorView.contentAttributes.of({
    'aria-label': part === 'title' ? 'Título de la nota' : 'Contenido de la nota',
    ...(part !== 'title' && { 'data-note-content': '' }),
    spellcheck: 'true',
    autocapitalize: 'sentences',
    autocorrect: 'on',
    // Las ventanas mueven el foco entre lo que lleva tabindex. Sin permiso para escribir también se
    // tiene que poder llegar y leer.
    tabindex: '0',
    ...(readOnly && { 'aria-readonly': 'true' }),
    ...(autofocus && { 'data-autofocus': '' }),
  }),
];

/** Si lo que se acaba de escribir a mano termina en `[[`. */
/** El título no tiene saltos de línea, tampoco al pegar. */
const oneLine = [
  Prec.highest(keymap.of([{ key: 'Enter', run: () => true }])),
  EditorView.clipboardInputFilter.of(text => text.replace(/\s*[\r\n]+\s*/g, ' ')),
  // El servidor no admite más. Acortarlo sí, también si ya era más largo.
  EditorState.changeFilter.of(
    ({ newDoc, startState }) => newDoc.length <= 200 || newDoc.length < startState.doc.length
  ),
];

/** Lo que se pide al escribir: enlazar una nota con `[[`, o a quién le toca con `@`. */
const wants = ({ docChanged, state, transactions }: ViewUpdate): 'link' | 'person' | null => {
  if (!docChanged || !transactions.some(transaction => transaction.isUserEvent('input.type')))
    return null;
  const { empty, head } = state.selection.main;
  if (!empty) return null;
  if (state.sliceDoc(Math.max(0, head - 2), head) === '[[') return 'link';
  const line = state.doc.lineAt(head);
  return asksPerson(line.text, head - line.from) ? 'person' : null;
};

/** El texto de la nota: se escribe Markdown y se ve con formato. Guarda exactamente lo escrito. */
export const NoteText = forwardRef<NoteTextHandle, NoteTextProps>(
  (
    {
      value,
      onChange,
      onBlur,
      readOnly,
      autofocus,
      images = [],
      imagesHidden = false,
      onOpenLink,
      onWantLink,
      onWantPerson,
      template,
    },
    ref
  ) => {
    const place = useRef<HTMLDivElement>(null);
    const view = useRef<EditorView>();
    const modes = useRef(new Compartment()).current;
    const calls = useRef({ onChange, onBlur, onOpenLink, onWantLink, onWantPerson });
    calls.current = { onChange, onBlur, onOpenLink, onWantLink, onWantPerson };
    // La lista llega nueva en cada pintado: solo cuenta si cambia lo que dice.
    const listed = JSON.stringify(images.map(({ id, url }) => [id.toLowerCase(), url]));
    const shown = useMemo(() => new Map(JSON.parse(listed) as [string, string][]), [listed]);
    const initial = useRef({ value, readOnly, autofocus, shown, imagesHidden, template }).current;

    useLayoutEffect(() => {
      const editor = new EditorView({
        parent: place.current ?? undefined,
        state: EditorState.create({
          doc: initial.value,
          selection: { anchor: EditorState.create({ doc: initial.value }).doc.length },
          extensions: [
            history(),
            initial.template ? templatePart.of(initial.template) : [],
            initial.template === 'title' ? oneLine : [],
            Prec.high(
              keymap.of([
                { key: 'Enter', run: command(continueList) },
                { key: 'Backspace', run: command(onlyCursor(leaveList)) },
                { key: 'Mod-b', run: command((...at) => toggleMark(...at, '**')) },
                { key: 'Mod-i', run: command((...at) => toggleMark(...at, '*')) },
              ])
            ),
            // Ctrl+Enter cierra la nota: no es del texto.
            keymap.of([
              ...defaultKeymap.filter(({ key }) => key !== 'Mod-Enter'),
              ...historyKeymap,
            ]),
            EditorView.lineWrapping,
            openLink.of(id => calls.current.onOpenLink(id)),
            look,
            modes.of(
              mode(
                initial.readOnly,
                initial.autofocus,
                initial.shown,
                initial.imagesHidden,
                initial.template
              )
            ),
            EditorView.updateListener.of(update => {
              if (
                update.docChanged &&
                !update.transactions.every(transaction => transaction.annotation(fromOutside))
              )
                calls.current.onChange(update.state.doc.toString());
              const wanted = wants(update);
              if (wanted === 'link') calls.current.onWantLink?.();
              if (wanted === 'person') calls.current.onWantPerson?.();
            }),
            EditorView.domEventHandlers({ blur: () => calls.current.onBlur() }),
          ],
        }),
      });
      view.current = editor;
      return () => editor.destroy();
    }, [initial, modes]);

    useLayoutEffect(() => {
      view.current?.dispatch({
        effects: modes.reconfigure(
          mode(readOnly, autofocus, shown, imagesHidden, initial.template)
        ),
      });
    }, [modes, readOnly, autofocus, shown, imagesHidden, initial]);

    const links = useNoteLinks();
    const names = usePeople();
    useLayoutEffect(() => {
      view.current?.dispatch({ effects: linksChanged.of(null) });
    }, [links, names]);

    // Una versión recuperada o traída de otro aparato: se cambia solo lo distinto, y el cursor aguanta.
    useLayoutEffect(() => {
      const editor = view.current;
      const next = value.replace(/\r\n?/g, '\n');
      const now = editor?.state.doc.toString() ?? next;
      if (!editor || now === next) return;
      const shortest = Math.min(now.length, next.length);
      let from = 0;
      while (from < shortest && now[from] === next[from]) from++;
      let same = 0;
      while (same < shortest - from && now[now.length - 1 - same] === next[next.length - 1 - same])
        same++;
      editor.dispatch({
        changes: { from, to: now.length - same, insert: next.slice(from, next.length - same) },
        // Ctrl+Z deshace lo que se escribe aquí, no lo que ha llegado.
        annotations: [fromOutside.of(true), Transaction.addToHistory.of(false)],
      });
    }, [value]);

    useImperativeHandle(ref, () => {
      const run = (edit: Editing) => {
        if (!view.current) return;
        command(edit)(view.current);
        view.current.focus();
      };
      return {
        focus: () => view.current?.focus(),
        list: kind => run((...at) => toggleList(...at, kind)),
        heading: () => run(nextHeading),
        bold: () => run((...at) => toggleMark(...at, '**')),
        insert: added =>
          run((_, from, to) => {
            const end = from + added.length;
            return { from, to, insert: added, select: [end, end] };
          }),
        person: (id, due) => run((text, _, to) => assignTask(text, to, id, due)),
        assigned: () => {
          const { doc, selection } = view.current?.state ?? {};
          return doc && selection ? personOfLine(doc.toString(), selection.main.head) : null;
        },
        link: id =>
          run((text, _, to) => {
            const from = text.slice(0, to).endsWith('[[') ? to - 2 : to;
            const end = from + linkTo(id).length;
            return { from, to, insert: linkTo(id), select: [end, end] };
          }),
      };
    }, []);

    return <div ref={place} className="note-editor-text" />;
  }
);
NoteText.displayName = 'NoteText';
