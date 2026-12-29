import type { Note, NoteBirth } from '../../types';
import { photoUrl } from '../../utils/localPhoto';
import { withSaved } from '../../utils/savedNote';
import {
  ask,
  type Copy,
  type Pending,
  PhoneDb,
  type SavedImage,
  type SavedPhoto,
  type Text,
  type Tx,
} from './db';
import { leftBehind, noteDown, wordsSaved } from './lastWords';

export type SavedNote = Partial<Note> & Pick<Note, 'id'>;
export type Choice = 'both' | 'mine' | 'other';
/** Dónde queda una nota al ordenarla. Sin carpeta (`null`), se olvida la que estuviera pendiente. */
export interface Place {
  inbox: boolean;
  folder?: string | null;
}
type Base = Text & { version: number };

export const sameText = (a: Text, b: Text) => a.title === b.title && a.content === b.content;
const textOf = ({ title, content }: Text): Text => ({ title, content });
export const baseOf = (note: Text & { version?: number }): Base => ({
  ...textOf(note),
  version: note.version ?? 1,
});
/** Lo que se ve: tras elegir la del ordenador, su texto, aunque antes suba el de aquí. */
export const shown = (entry: Pending): Text => textOf(entry.then ?? entry);
/** El texto que toca enviar: el de otra ventana, si lo hay, va antes. */
export const sending = (entry: Pending): Text => textOf(entry.before?.[0] ?? entry);
const isEmpty = (text: Text) => !text.title.trim() && !text.content.trim();

/** Si ya no queda nada que decirle al servidor. */
const settled = (entry: Pending) =>
  !entry.create &&
  !entry.trash &&
  !entry.trashed &&
  !entry.folder &&
  entry.inbox === undefined &&
  !entry.photos?.length &&
  !entry.then &&
  !entry.before?.length &&
  !entry.other &&
  !entry.separate &&
  !entry.sent.length &&
  sameText(entry, entry.base);

/** Lo que falta decir de la bandeja al quedar creada: si ya se dijo, otro aparato pudo ordenarla. */
const inboxLeft = (entry: Pending, saved: SavedNote) =>
  entry.create && (entry.inboxSent || saved.inbox === entry.inbox) ? undefined : entry.inbox;

const newEntry = (id: string, base: Base, at: number): Pending => ({
  id,
  base,
  ...textOf(base),
  sent: [],
  since: at,
  changed: at,
});

const TABLES = ['notes', 'queue', 'photos'] as const;
const CHANNEL = 'olympus-offline';
/** Cuántas veces se ha cambiado aquí algo guardado, para no pisarlo con una respuesta anterior. */
const editsOf = (key: string) => `${key}.edits`;

/**
 * Las notas de una cuenta guardadas en este teléfono: la copia de lo que hay en el servidor y,
 * encima, lo que falta por subir. El disco manda: cada cambio es una transacción que lee, cambia
 * y escribe, y lo que hay en memoria es solo su reflejo para pintar.
 */
export class PhoneStore {
  private copies = new Map<string, Copy>();
  private queue = new Map<string, Pending>();
  private listeners = new Set<() => void>();
  private channel?: BroadcastChannel;
  /** Notas que han cambiado mientras se bajaba la lista: lo bajado ya no vale para ellas. */
  private touched?: Set<string>;
  /** Lo último que ha guardado esta ventana en cada nota. */
  private own = new Map<string, Text>();
  private live = true;
  private shownNotes?: Note[];
  /** Si la lista del servidor se ha bajado entera alguna vez: sin eso, faltan notas. */
  complete = false;
  /** Cuándo se bajó por última vez. */
  pulledAt?: number;
  /** Abierta en esta ventana o con texto sin guardar: aunque ya no esté en el servidor, no se quita de delante. */
  inUse: (id: string) => boolean = () => false;

  private constructor(private db: PhoneDb) {}

  static async open(account: string): Promise<PhoneStore> {
    const store = new PhoneStore(new PhoneDb(account));
    await store.reload();
    // Se cerró la app a mitad de un guardado: se termina ahora.
    for (const { id, fields, base, folder, born, inbox } of leftBehind(account))
      await store.save(id, fields, base, folder, born, inbox).catch(() => undefined);
    store.pulledAt = await store.get<number>('pulled');
    store.complete = !!store.pulledAt;
    if (typeof BroadcastChannel !== 'undefined') {
      store.channel = new BroadcastChannel(CHANNEL);
      store.channel.onmessage = event => {
        if (event.data === account) void store.reload().catch(() => undefined);
      };
    }
    return store;
  }

  get account() {
    return this.db.account;
  }
  get isOpen() {
    return this.live;
  }

  close() {
    this.live = false;
    this.channel?.close();
    this.listeners.clear();
    this.db.close();
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit() {
    this.shownNotes = undefined;
    this.listeners.forEach(listener => listener());
  }

  /** Vuelve a leer el disco: otra ventana de la app lo ha cambiado. */
  async reload() {
    const [copies, queue] = await this.db.run(TABLES, 'readonly', tx =>
      Promise.all([ask<Copy[]>(tx.notes.getAll()), ask<Pending[]>(tx.queue.getAll())])
    );
    if (!this.live) return;
    const inUse = Array.from(this.copies).filter(([id]) => this.inUse(id));
    this.copies = new Map([...inUse, ...copies.map(copy => [copy.id, copy] as const)]);
    this.queue = new Map(queue.map(entry => [entry.id, entry]));
    this.emit();
  }

  /**
   * Cambia las notas `ids` de una vez. Al volver, el cambio ya está en el disco. Las de `keep` que no
   * estén en el disco siguen en la lista de esta ventana. `work` puede añadir a `ids` las que
   * descubra por el camino.
   */
  private async change<T>(
    ids: string[],
    work: (tx: Tx) => Promise<T>,
    keep: (id: string) => boolean = () => false
  ): Promise<T> {
    const [result, rows] = await this.db.run(TABLES, 'readwrite', async tx => {
      const value = await work(tx);
      const after = await Promise.all(
        ids.map(async id => ({
          id,
          copy: await ask<Copy | undefined>(tx.notes.get(id)),
          entry: await ask<Pending | undefined>(tx.queue.get(id)),
        }))
      );
      return [value, after] as const;
    });
    for (const { id, copy, entry } of rows) {
      if (copy) this.copies.set(id, copy);
      else if (!keep(id)) this.copies.delete(id);
      if (entry) this.queue.set(id, entry);
      else this.queue.delete(id);
      this.touched?.add(id);
    }
    if (this.live) {
      this.emit();
      this.channel?.postMessage(this.account);
    }
    return result;
  }

  private write(tx: Tx, entry: Pending) {
    if (settled(entry)) tx.queue.delete(entry.id);
    else tx.queue.put(entry);
  }

  /** Quita lo pendiente de una nota y las fotos que solo estaban aquí. */
  private erase(tx: Tx, entry: Pending | undefined) {
    if (!entry) return;
    entry.photos?.forEach(photo => tx.photos.delete(photo));
    tx.queue.delete(entry.id);
  }

  /** Lo que falta por subir, de lo más antiguo a lo más nuevo. */
  pending(): Pending[] {
    return Array.from(this.queue.values()).sort((a, b) => a.since - b.since);
  }
  entry(id: string): Pending | undefined {
    return this.queue.get(id);
  }

  /** Las notas como se ven aquí: lo del servidor con lo de este teléfono encima. */
  notes(): Note[] {
    if (!this.shownNotes) {
      const notes: Note[] = [];
      this.copies.forEach(({ id, note }) => {
        const entry = this.queue.get(id);
        if (!entry?.trash) notes.push(entry ? this.over(note, entry) : note);
      });
      this.queue.forEach(entry => {
        if (!entry.trash && !this.copies.has(entry.id)) notes.push(this.over(undefined, entry));
      });
      this.shownNotes = notes.sort(
        (a, b) =>
          Number(b.is_pinned) - Number(a.is_pinned) || b.updated_at.localeCompare(a.updated_at)
      );
    }
    return this.shownNotes;
  }
  /** Las que van a la papelera y el servidor aún no lo sabe. */
  trashed(): Note[] {
    return Array.from(this.queue.values())
      .filter(entry => entry.trash)
      .map(entry => this.over(this.copies.get(entry.id)?.note, entry));
  }
  note(id: string): Note | undefined {
    return this.notes().find(note => note.id === id);
  }

  /**
   * La base con la que se apunta lo escrito fuera de un guardado. Si el servidor ya tiene la nota,
   * nunca es la de una nota nueva: al volver sin copia, lo apuntado se tomaría por un alta repetida
   * y se daría por subido.
   */
  knownBase(id: string, base: Base): Base {
    const copy = this.copies.get(id);
    if (!copy) return base;
    const own = base.version >= copy.mine && base.version <= (copy.note.version ?? 1);
    return own ? baseOf(copy.note) : { ...base, version: Math.max(base.version, 1) };
  }

  private over(note: Note | undefined, entry: Pending): Note {
    const changed = new Date(entry.changed).toISOString();
    return {
      ...(note ?? {
        id: entry.id,
        user_id: this.account,
        is_pinned: false,
        is_marked: false,
        color: null,
        created_at: new Date(entry.since).toISOString(),
        version: entry.base.version,
      }),
      ...shown(entry),
      inbox: entry.inbox ?? note?.inbox,
      diary_day: entry.born?.diaryDay ?? note?.diary_day,
      images: [...(note?.images ?? []), ...(entry.photos ?? []).map(photoUrl)],
      updated_at: note && sameText(note, shown(entry)) ? note.updated_at : changed,
    };
  }

  /**
   * Guarda aquí lo escrito; subirlo es cosa de la pasada. `base` es la nota sobre la que se
   * escribió: si no hay copia ni nada pendiente y viene con versión 0, es una nota nueva.
   */
  async save(
    id: string,
    fields: Partial<Text>,
    base: Base,
    folder?: string,
    born?: NoteBirth,
    inbox?: boolean
  ): Promise<Note> {
    noteDown(this.account, { id, fields, base, folder, born, inbox });
    const saved = await this.change([id], async tx => {
      const at = Date.now();
      const copy = await ask<Copy | undefined>(tx.notes.get(id));
      let entry = await ask<Pending | undefined>(tx.queue.get(id));
      if (!entry) {
        // Entre `mine` y la versión de la copia solo ha escrito este teléfono: lo que se tenía
        // delante es una versión anterior de lo propio, no un cambio de otro sitio.
        const own = copy && base.version >= copy.mine && base.version <= (copy.note.version ?? 1);
        entry = newEntry(id, own ? baseOf(copy.note) : base, at);
        // La de un día tiene siempre el mismo id: puede haber bajado ya, hecha en otro aparato, sin
        // que se viera al escribir. Se crea igual, y el servidor contesta que ya existe.
        if (base.version === 0 && (!copy || born?.diaryDay)) {
          entry.create = true;
          if (inbox) entry.inbox = true;
        }
      }
      const seen = shown(entry);
      const text = { ...seen, ...fields };
      const next: Pending = { ...entry, changed: at, error: undefined };
      const mine = this.own.get(id);
      this.own.set(id, text);
      if (![base, text, mine].some(one => one && sameText(one, seen)) && !isEmpty(seen)) {
        // Lo ha escrito otra ventana y aquí no se había visto: no se pisa, va antes. Si ya es lo
        // que tiene el servidor, basta con que lo de aquí no se junte con ello en el historial.
        const texts = entry.then ? [textOf(entry), seen] : [seen];
        const known = sameText(entry, entry.base) && !entry.then && !entry.sent.length;
        next.before = [...(entry.before ?? []), ...(known ? [] : texts)];
        Object.assign(next, text, { then: undefined });
      } else if (entry.then) next.then = text;
      else Object.assign(next, text);
      if (folder) next.folder = folder;
      if (born && next.create) next.born = born;
      this.write(tx, next);
      return text;
    });
    wordsSaved(this.account, id, saved);
    const note = this.note(id);
    if (note) return note;
    // Está de camino a la papelera: se guarda igual, pero ya no sale en la lista.
    return this.over(this.copies.get(id)?.note, this.queue.get(id) ?? newEntry(id, base, 0));
  }

  /**
   * Guarda en la bandeja algo recibido de fuera, con sus fotos, todo de una vez. Repetirlo con el
   * mismo id no lo duplica ni pisa lo que se haya escrito después.
   */
  async capture(id: string, text: Text, photos: SavedPhoto[] = []) {
    await this.change([id], async tx => {
      if (await ask<Copy | undefined>(tx.notes.get(id))) return;
      if (await ask<Pending | undefined>(tx.queue.get(id))) return;
      photos.forEach(photo => tx.photos.put(photo));
      tx.queue.put({
        ...newEntry(id, { title: '', content: '', version: 0 }, Date.now()),
        ...textOf(text),
        create: true,
        inbox: true,
        photos: photos.length ? photos.map(photo => photo.id) : undefined,
      });
    });
  }

  /** Lo pendiente de una nota o, si no hay nada, una entrada nueva sobre su copia. */
  private async entryOf(tx: Tx, id: string): Promise<Pending | undefined> {
    const entry = await ask<Pending | undefined>(tx.queue.get(id));
    if (entry) return entry;
    const copy = await ask<Copy | undefined>(tx.notes.get(id));
    return copy && newEntry(id, baseOf(copy.note), Date.now());
  }

  /**
   * Saca notas de la bandeja o las devuelve. Se apunta siempre, aunque la copia ya diga lo mismo:
   * puede haber un cambio contrario de camino al servidor.
   */
  async place(ids: string[], { inbox, folder }: Place) {
    await this.change(ids, async tx => {
      for (const id of ids) {
        const entry = await this.entryOf(tx, id);
        if (!entry) continue;
        const next: Pending = { ...entry, inbox, error: undefined };
        // Lo que ya se haya mandado al crearla era lo de antes: esto aún no lo sabe el servidor.
        next.inboxSent = entry.create ? false : undefined;
        if (folder !== undefined) next.folder = folder ?? undefined;
        tx.queue.put(next);
      }
    });
  }

  /** Pone fotos de este teléfono en una nota. Devuelve si la nota está aquí. */
  async addPhotos(id: string, photos: SavedPhoto[]): Promise<boolean> {
    return this.change([id], async tx => {
      const entry = await this.entryOf(tx, id);
      if (!entry) return false;
      photos.forEach(photo => tx.photos.put(photo));
      tx.queue.put({
        ...entry,
        photos: [...(entry.photos ?? []), ...photos.map(photo => photo.id)],
        error: undefined,
      });
      return true;
    });
  }

  /**
   * Junta una nota con otra de una vez: `targetId` recibe el texto y las fotos, y `id` va a la
   * papelera cuando eso haya subido. `seen` es el texto que tenía delante quien las junta; si ya es
   * otro, no se toca nada.
   */
  async join(
    id: string,
    targetId: string,
    seen: Text,
    added: string,
    photos: SavedPhoto[] = []
  ): Promise<boolean> {
    return this.change([id, targetId], async tx => {
      const source = await this.entryOf(tx, id);
      const target = await this.entryOf(tx, targetId);
      if (!source || !target || source.trash || target.trash) return false;
      const text = shown(target);
      if (!sameText(text, seen)) return false;
      const changed = Date.now();
      const joined = { ...text, content: text.content + added };
      photos.forEach(photo => tx.photos.put(photo));
      this.write(tx, {
        ...target,
        ...(target.then ? { then: joined } : joined),
        photos: photos.length
          ? [...(target.photos ?? []), ...photos.map(photo => photo.id)]
          : target.photos,
        error: undefined,
        changed,
      });
      tx.queue.put({
        ...source,
        trash: true,
        confirmShared: undefined,
        after: [targetId],
        error: undefined,
        changed,
      });
      return true;
    });
  }

  /** Las que se han juntado con esta y esperan a que suba, también desde otra ventana. */
  private async joinedTo(tx: Tx, id: string): Promise<Pending[]> {
    const all = await ask<Pending[]>(tx.queue.getAll());
    return all.filter(entry => entry.after?.includes(id));
  }

  async photo(id: string): Promise<SavedPhoto | undefined> {
    return this.db.run(['photos'], 'readonly', tx =>
      ask<SavedPhoto | undefined>(tx.photos.get(id))
    );
  }
  /** Apunta con qué id la tiene el servidor; sin id, hay que volver a subirla. */
  async photoSent(id: string, attachment?: string) {
    await this.db.run(['photos'], 'readwrite', async tx => {
      const photo = await ask<SavedPhoto | undefined>(tx.photos.get(id));
      if (photo) tx.photos.put({ ...photo, attachment });
    });
  }
  /** La foto deja de esperar: ya está en la nota (`saved`) o se ha quitado. */
  async photoDone(id: string, photo: string, saved?: SavedNote) {
    await this.change([id], async tx => {
      const entry = await ask<Pending | undefined>(tx.queue.get(id));
      const merged = saved && this.merge(await ask<Copy | undefined>(tx.notes.get(id)), saved);
      if (merged) tx.notes.put(merged);
      tx.photos.delete(photo);
      if (!entry) return;
      const photos = entry.photos?.filter(other => other !== photo);
      this.write(tx, { ...entry, photos: photos?.length ? photos : undefined, error: undefined });
    });
  }

  /** A la papelera. Una nota nueva y vacía que nunca salió de aquí se quita sin más. */
  async trash(ids: string[], confirmShared = false) {
    await this.change(ids, async tx => {
      const at = Date.now();
      for (const id of ids) {
        const copy = await ask<Copy | undefined>(tx.notes.get(id));
        const entry =
          (await ask<Pending | undefined>(tx.queue.get(id))) ??
          (copy && newEntry(id, baseOf(copy.note), at));
        if (!entry) continue;
        const nothing = isEmpty(shown(entry)) && !entry.before && !entry.photos?.length;
        if (entry.create && !entry.sent.length && nothing) tx.queue.delete(id);
        else
          tx.queue.put({
            ...entry,
            trash: true,
            confirmShared: confirmShared || undefined,
            error: undefined,
            changed: at,
          });
      }
    });
  }

  /** Deshace lo que aún no se había confirmado; devuelve las que ya están en la papelera. */
  async untrash(ids: string[]): Promise<string[]> {
    return this.change(ids, async tx => {
      const left: string[] = [];
      for (const id of ids) {
        const entry = await ask<Pending | undefined>(tx.queue.get(id));
        if (entry?.trash)
          this.write(tx, {
            ...entry,
            trash: undefined,
            confirmShared: undefined,
            after: undefined,
          });
        else if (!entry) left.push(id);
      }
      return left;
    });
  }

  /** Lo que se hace con una nota que cambió en dos sitios. Vale al momento, también sin red. */
  async choose(id: string, choice: Choice, copyId: string = crypto.randomUUID(), folder?: string) {
    const ids = [id, copyId];
    await this.change(ids, async tx => {
      const entry = await ask<Pending | undefined>(tx.queue.get(id));
      if (!entry?.other) return;
      const at = Date.now();
      const other = baseOf(entry.other);
      const rest: Pending = { ...entry, other: undefined };
      if (choice === 'both') {
        tx.queue.put({
          ...newEntry(copyId, { title: '', content: '', version: 0 }, at),
          ...textOf(entry),
          before: entry.before,
          create: true,
          folder,
        });
        // Lo juntado puede ir en cualquiera de las dos.
        for (const source of await this.joinedTo(tx, id)) {
          tx.queue.put({ ...source, after: [...source.after!, copyId] });
          ids.push(source.id);
        }
        this.write(tx, {
          ...rest,
          ...textOf(other),
          base: other,
          sent: [],
          separate: undefined,
          then: undefined,
          before: undefined,
        });
        return;
      }
      const copy = await ask<Copy | undefined>(tx.notes.get(id));
      // Al quedarse con lo de aquí, lo que siga escribiendo quien tiene la nota abierta también vale.
      if (choice === 'mine' && copy)
        tx.notes.put({ ...copy, mine: Math.min(copy.mine, entry.base.version) });
      tx.queue.put({
        ...rest,
        base: other,
        sent: [],
        separate: true,
        then: choice === 'other' ? textOf(other) : undefined,
        changed: at,
      });
    });
  }

  /** Para la pasada: cambia lo pendiente de una nota partiendo de lo que haya en el disco. */
  async update(id: string, edit: (entry: Pending) => Pending): Promise<Pending | undefined> {
    return this.change([id], async tx => {
      const entry = await ask<Pending | undefined>(tx.queue.get(id));
      const next = entry && edit(entry);
      if (next) this.write(tx, next);
      return next;
    });
  }

  /** La nota ya no está en el servidor y aquí no queda nada que salvar. */
  async drop(id: string) {
    await this.change([id], async tx => {
      tx.notes.delete(id);
      this.erase(tx, await ask<Pending | undefined>(tx.queue.get(id)));
    });
  }

  /**
   * Ya está en la papelera. Si se ha deshecho mientras tanto, la entrada se queda para volver; si
   * se ha escrito algo más, para que también eso llegue a la papelera.
   */
  async trashDone(id: string) {
    await this.change([id], async tx => {
      const entry = await ask<Pending | undefined>(tx.queue.get(id));
      if (entry && !entry.trash) return;
      if (entry && (entry.then || entry.before?.length || entry.photos?.length)) return;
      if (entry && !sameText(entry, entry.base)) return;
      tx.notes.delete(id);
      this.erase(tx, entry);
    });
  }

  /** Ya no existe donde estaba, pero aquí hay texto sin subir: sigue como nota nueva. */
  async renew(id: string, newId: string = crypto.randomUUID()): Promise<string | undefined> {
    const ids = [id, newId];
    return this.change(ids, async tx => {
      const entry = await ask<Pending | undefined>(tx.queue.get(id));
      const copy = await ask<Copy | undefined>(tx.notes.get(id));
      tx.notes.delete(id);
      tx.queue.delete(id);
      if (!entry) return undefined;
      // Lo que se subió era para la nota que ya no está: se sube otra vez para la nueva.
      for (const photo of entry.photos ?? []) {
        const kept = await ask<SavedPhoto | undefined>(tx.photos.get(photo));
        if (kept?.attachment) tx.photos.put({ ...kept, attachment: undefined });
      }
      tx.queue.put({
        ...newEntry(newId, { title: '', content: '', version: 0 }, entry.since),
        ...shown(entry),
        before: entry.before,
        create: true,
        trash: entry.trash,
        after: entry.after,
        folder: entry.folder,
        born: entry.create
          ? entry.born
          : copy?.note.diary_day
            ? { diaryDay: copy.note.diary_day }
            : undefined,
        inbox: entry.inbox ?? copy?.note.inbox,
        photos: entry.photos,
        changed: entry.changed,
      });
      for (const source of await this.joinedTo(tx, id)) {
        tx.queue.put({ ...source, after: source.after!.map(one => (one === id ? newId : one)) });
        ids.push(source.id);
      }
      return newId;
    });
  }

  /**
   * El servidor ha guardado `saved`, que lleva el texto `sent`. Lo escrito mientras tanto sigue
   * pendiente, ya sobre la versión nueva.
   */
  async confirm(id: string, saved: SavedNote, sent: Text) {
    await this.change([id], async tx => {
      const copy = await ask<Copy | undefined>(tx.notes.get(id));
      const entry = await ask<Pending | undefined>(tx.queue.get(id));
      const merged = this.merge(copy, saved);
      if (!merged) return;
      // Mientras contestaba, la copia ya había traído algo más nuevo de otro sitio.
      const newer =
        (merged.note.version ?? 1) > (saved.version ?? 1) && !sameText(merged.note, sent);
      const from = entry?.base.version;
      if (newer) merged.mine = merged.note.version ?? 1;
      else if (copy && from !== undefined && from >= copy.mine && from <= (copy.note.version ?? 1))
        merged.mine = copy.mine;
      else merged.mine = from ?? merged.note.version ?? 1;
      tx.notes.put(merged);
      if (!entry) return;
      const waiting = !!entry.before?.length;
      const before =
        waiting && sameText(sending(entry), sent) ? entry.before!.slice(1) : entry.before;
      const wrote = waiting || (!entry.then && !sameText(entry, sent));
      const covers = newer && wrote && !sameText(entry, merged.note);
      if (covers && !entry.trash && !entry.then) {
        tx.queue.put({
          ...entry,
          create: undefined,
          born: undefined,
          separate: undefined,
          error: undefined,
          sent: [],
          before,
          inbox: inboxLeft(entry, saved),
          inboxSent: undefined,
          other: merged.note,
        });
        return;
      }
      const next: Pending = {
        ...entry,
        create: undefined,
        born: undefined,
        // Va a la papelera sin preguntar: lo del otro aparato no puede perderse del historial.
        separate: covers || (waiting && entry.separate) || undefined,
        other: undefined,
        error: undefined,
        base: baseOf(merged.note),
        sent: [],
        before: waiting ? before : undefined,
        inbox: inboxLeft(entry, saved),
        inboxSent: undefined,
      };
      if (entry.then && !waiting && sameText(entry, sent)) {
        Object.assign(next, textOf(entry.then), { then: undefined });
        // Lo elegido queda en su propia versión, sin juntarse con la que se acaba de guardar.
        next.separate = sameText(next, next.base) ? undefined : true;
      } else if (newer && !wrote) {
        // Lo de aquí ya está guardado debajo: vale lo más nuevo, sin volver a subir lo propio.
        Object.assign(next, textOf(merged.note));
      }
      this.write(tx, next);
    });
  }

  /**
   * El servidor tiene otra versión. Solo se pregunta si de verdad la ha cambiado alguien y aquí
   * hay algo distinto que perder; el texto que quede debajo sigue en el historial de la nota.
   * `created`: al repetir el alta con ese texto, la nota ya existía.
   */
  async clash(id: string, saved: SavedNote, created?: Text) {
    await this.change([id], async tx => {
      const copy = await ask<Copy | undefined>(tx.notes.get(id));
      const entry = await ask<Pending | undefined>(tx.queue.get(id));
      const merged = this.merge(copy, saved);
      if (!merged) return;
      if (entry && created) {
        entry.sent = entry.sent.filter(text => !sameText(text, created));
        // Un id al azar solo existe si este texto ya llegó y después cambió. El de un día puede
        // haberlo creado otro aparato: ahí este texto no ha llegado nunca y no se da por subido.
        if (!entry.born?.diaryDay) {
          entry.base = { ...created, version: 1 };
          if (entry.before?.length && sameText(sending(entry), created))
            entry.before = entry.before.slice(1);
        }
      }
      const { note } = merged;
      const own = !!entry && [entry.base, ...entry.sent].some(text => sameText(text, note));
      if (own) merged.mine = Math.min(merged.mine, copy?.mine ?? entry.base.version);
      tx.notes.put(merged);
      if (!entry) return;
      const next: Pending = {
        ...entry,
        base: baseOf(note),
        sent: [],
        create: undefined,
        born: undefined,
        inbox: inboxLeft(entry, saved),
        inboxSent: undefined,
        other: undefined,
      };
      const untouched = !entry.then && !entry.before?.length && !entry.sent.length;
      if (untouched && sameText(entry, entry.base)) {
        // Aquí no se había cambiado el texto: vale el del servidor.
        this.write(tx, { ...next, ...textOf(note), separate: undefined });
      } else if (own || sameText(shown(entry), note) || sameText(entry, note)) {
        this.write(tx, { ...next, separate: entry.then ? true : entry.separate });
      } else if (entry.separate) {
        // Ya se eligió: se mantiene lo elegido sobre lo más nuevo.
        const follow = entry.then && sameText(entry.then, entry.base);
        this.write(tx, { ...next, then: follow ? textOf(note) : entry.then });
      } else if (entry.trash) {
        this.write(tx, { ...next, separate: true });
      } else {
        const { inbox, inboxSent } = next;
        const known = { create: undefined, born: undefined, inbox, inboxSent };
        tx.queue.put({ ...entry, ...known, sent: [], other: note });
      }
    });
  }

  private merge(copy: Copy | undefined, saved: SavedNote): Copy | undefined {
    if (!copy) {
      if (saved.title === undefined || saved.user_id === undefined) return undefined;
      return { id: saved.id, note: saved as Note, mine: saved.version ?? 1 };
    }
    const [note] = withSaved([copy.note], saved);
    const kept = sameText(note, copy.note) || note.version === copy.note.version;
    return { id: copy.id, note, mine: kept ? copy.mine : (note.version ?? 1) };
  }

  /** Una nota tal como la acaba de dar el servidor: al fijarla, al ponerle una imagen... */
  async learn(saved: SavedNote) {
    await this.change([saved.id], async tx => {
      const copy = this.merge(await ask<Copy | undefined>(tx.notes.get(saved.id)), saved);
      if (copy) tx.notes.put(copy);
    });
  }

  /** Estas notas ya no están en la lista del servidor. */
  async forget(ids: string[]) {
    await this.change(ids, async tx => {
      ids.forEach(id => tx.notes.delete(id));
    });
  }

  /** Baja la lista entera. Lo que cambie aquí mientras llega no se pisa, y lo que esté en uso no se quita. */
  async pull(fetch: () => Promise<Note[]>) {
    const touched = new Set<string>();
    this.touched = touched;
    const saved = (tx: Tx) => ask<Copy[]>(tx.notes.getAll());
    const byId = (copies: Copy[]) => new Map(copies.map(copy => [copy.id, copy]));
    try {
      // `touched` solo sabe de esta ventana; lo que guarden las demás se ve comparando con esto.
      const start = byId(await this.db.run(TABLES, 'readonly', saved));
      const list = await fetch();
      this.complete = true;
      const news = new Map(list.map(note => [note.id, note]));
      const ids = Array.from(
        new Set([...this.copies.keys(), ...start.keys(), ...news.keys()])
      ).filter(id => !touched.has(id));
      await this.change(
        ids,
        async tx => {
          const [copies, queue] = await Promise.all([
            saved(tx),
            ask<IDBValidKey[]>(tx.queue.getAllKeys()),
          ]);
          const known = byId(copies);
          const waiting = new Set(queue);
          for (const id of ids) {
            const before = known.get(id);
            if (JSON.stringify(before) !== JSON.stringify(start.get(id))) continue;
            const note = news.get(id);
            // Con algo por subir, la copia se queda: la pasada verá que ya no está y lo dirá.
            if (note) {
              const copy = this.merge(before, note);
              if (copy && JSON.stringify(copy) !== JSON.stringify(before)) tx.notes.put(copy);
            } else if (!waiting.has(id) && !this.inUse(id)) tx.notes.delete(id);
          }
        },
        this.inUse
      );
      this.pulledAt = Date.now();
      await this.set('pulled', this.pulledAt);
    } finally {
      if (this.touched === touched) this.touched = undefined;
    }
  }

  async get<T>(key: string): Promise<T | undefined> {
    return this.db.run(['kv'], 'readonly', tx => ask<T | undefined>(tx.kv.get(key)));
  }
  async set(key: string, value: unknown) {
    await this.db.run(['kv'], 'readwrite', async tx => {
      tx.kv.put(value, key);
    });
  }
  /**
   * Se llama al pedir algo al servidor; lo que devuelve guarda la respuesta, salvo que lo guardado
   * se cambiara aquí (`edit`) después de pedirla.
   */
  keeper<T>(key: string) {
    // El disco atiende por orden, también entre ventanas.
    const before = this.get<number>(editsOf(key));
    before.catch(() => undefined);
    return async (value: T) => {
      const edits = await before;
      await this.db.run(['kv'], 'readwrite', async tx => {
        if ((await ask<number | undefined>(tx.kv.get(editsOf(key)))) === edits)
          tx.kv.put(value, key);
      });
    };
  }
  /** Cambia algo guardado, si lo hay, sin perder otro cambio que llegue a la vez. */
  async edit<T>(key: string, change: (saved: T) => T) {
    await this.db.run(['kv'], 'readwrite', async tx => {
      const edits = await ask<number | undefined>(tx.kv.get(editsOf(key)));
      const saved = await ask<T | undefined>(tx.kv.get(key));
      tx.kv.put((edits ?? 0) + 1, editsOf(key));
      if (saved !== undefined) tx.kv.put(change(saved), key);
    });
  }

  /** Las imágenes guardadas aquí y lo que ocupa cada una. */
  async images(): Promise<Map<string, number>> {
    const all = await this.db.run(['images'], 'readonly', tx =>
      ask<SavedImage[]>(tx.images.getAll())
    );
    return new Map(all.map(({ id, blob }) => [id, blob.size]));
  }
  async image(id: string): Promise<Blob | undefined> {
    const saved = await this.db.run(['images'], 'readonly', tx =>
      ask<SavedImage | undefined>(tx.images.get(id))
    );
    return saved?.blob;
  }
  async keepImage(id: string, blob: Blob) {
    await this.db.run(['images'], 'readwrite', async tx => {
      tx.images.put({ id, blob });
    });
  }
  async dropImages(ids: string[]) {
    if (!ids.length) return;
    await this.db.run(['images'], 'readwrite', async tx => {
      ids.forEach(id => tx.images.delete(id));
    });
  }

  /** Quita la copia de las notas y conserva solo lo que falta por subir, con sus fotos. */
  async keepOnlyPending() {
    await this.db.run(['notes', 'kv', 'images'], 'readwrite', async tx => {
      tx.notes.clear();
      tx.kv.clear();
      tx.images.clear();
    });
    this.complete = false;
    await this.reload();
  }
}
