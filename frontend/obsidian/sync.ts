import { randomUUID } from 'node:crypto';
import { Api, Listing, ListedNote, Refused, RemoteNote, Stop } from './api';
import {
  Block,
  copyFile,
  fromVaultBody,
  imageFile,
  IMAGES_FOLDER,
  linkedIds,
  markedIds,
  OUR_EXTRAS,
  pairPictures,
  PictureMemory,
  pictureTarget,
  pictureTokens,
  placePictures,
  toVaultBody,
  withoutImages,
  writeFile,
} from './file';
import { LinkIndex, linkTo, PictureIndex, stemOf, titleOfPath, topOf } from './links';
import { copiesIn, knownPictures, pictureMemory, uploadPictures } from './pictures';
import { decide, Folder, Remote, Verdict } from './plan';
import { Entry, Problem, Store, Upload } from './state';
import { hashOf, pathKey, Vault, VaultFile } from './vault';

/** Un archivo recién cambiado puede estar a medio escribir. */
const QUIET_MS = 10_000;
/** Si faltan más de golpe, seguramente no es que se hayan querido borrar. */
export const MANY = 5;
const READ_AT_ONCE = 20;

export interface Options {
  /** Solo decir qué se haría. */
  simulate?: boolean;
  confirmDeletes?: boolean;
  /** Empezar como si no se supiera nada: no borra, y ante la duda guarda las dos copias. */
  reconcile?: boolean;
  now?: () => Date;
}
export type Kind =
  | 'subidas'
  | 'cambiadas en Olympus'
  | 'a la papelera de Olympus'
  | 'imágenes subidas'
  | 'bajadas'
  | 'cambiadas en la bóveda'
  | 'a la papelera de la bóveda'
  | 'con dos versiones';
export interface Report {
  counts: Partial<Record<Kind, number>>;
  /** Se quedan para la próxima pasada: algo cambió mientras tanto. */
  later: number;
  /** Archivos con alguna imagen que no ha subido. */
  localImages: number;
  problems: Problem[];
}

/** Lo que dice un archivo, ya en el idioma de Olympus. */
interface Reading {
  title: string;
  content: string;
  body: string;
  links: Map<string, string>;
  open: string[];
  pictures: [string, string][];
  waiting: string[];
  folder: Folder;
  /** Está donde la llave no llega o donde no van notas: se queda, pero no se mueve en Olympus. */
  outside?: string;
}
interface Item {
  id: string;
  entry?: Entry;
  file?: VaultFile;
  /** Dónde acabará su archivo. */
  path?: string;
  /** Las imágenes que han subido y que el texto de Olympus todavía no lleva. */
  found?: Map<string, string>;
}
type Kept = Extract<Verdict, { do: 'keep' }>;
interface Job {
  kinds: Kind[];
  path: string;
  run: () => Promise<void>;
}

const GONE = 'La bóveda ha desaparecido a mitad. No se toca nada más.';
const OUTSIDE = 'está fuera de las carpetas de la llave';
const IN_IMAGES = `la carpeta ${IMAGES_FOLDER} no es para notas`;

export async function syncOnce(
  vault: Vault,
  store: Store,
  api: Api,
  options: Options = {}
): Promise<Report> {
  const { report, again } = await onePass(vault, store, api, options, {});
  if (!again || options.simulate) {
    return report;
  }
  // Una imagen es de una nota: las de las notas recién creadas no podían subir antes que ellas.
  const next = { ...options, reconcile: false };
  return (await onePass(vault, store, api, next, report.counts)).report;
}

async function onePass(
  vault: Vault,
  store: Store,
  api: Api,
  options: Options,
  counts: Report['counts']
): Promise<{ report: Report; again: boolean }> {
  const now = options.now ?? (() => new Date());
  const { state } = store;
  const report: Report = { counts, later: 0, localImages: 0, problems: [] };
  const problem = (path: string, why: string) => report.problems.push({ path, why });
  const count = (kind: Kind, n = 1) => (report.counts[kind] = (report.counts[kind] ?? 0) + n);
  const withLocal = new Set<string>();
  let again = false;

  const mark = await vault.readMark();
  if (!mark || mark.id !== state.vault) {
    throw new Stop('Esta carpeta no es la bóveda de Olympus, o su disco no está. No se toca nada.');
  }
  const inStep =
    mark.counter === state.counter || (state.raising && mark.counter === state.counter + 1);
  if (!inStep && !options.reconcile) {
    throw new Stop(
      'La bóveda y lo que recuerda este programa no son del mismo momento: parece una copia ' +
        'restaurada. No se toca nada. Para seguir sin borrar nada: sincronizar --reconciliar'
    );
  }
  let listing = await api.list();
  if (state.account && state.account !== listing.account) {
    throw new Stop('Esta llave es de otra cuenta. Cada cuenta necesita su propia bóveda.');
  }
  const scan = await vault.scan();
  if ((await vault.readMark())?.id !== state.vault) {
    throw new Stop(GONE);
  }

  const remembered = new Map(store.entries);
  if (!options.simulate) {
    state.account = listing.account;
    state.counter = Math.max(mark.counter, inStep ? 0 : state.counter);
    state.raising = false;
    if (options.reconcile) {
      for (const id of [...store.entries.keys()]) {
        await store.forget(id);
      }
    }
  }
  let begun = false;
  let counter = mark.counter;
  /**
   * Antes de cada cambio: la bóveda sigue ahí. Sin su disco, la carpeta vacía que queda se llenaría.
   * El contador sube justo antes del primero, en los dos sitios.
   */
  const begin = async () => {
    const current = await vault.readMark();
    if (current?.id !== state.vault || current.counter !== counter) {
      throw new Stop(GONE);
    }
    if (!begun) {
      state.raising = true;
      await store.saveState();
      await vault.writeMark({ id: state.vault, counter: state.counter + 1 });
      counter = ++state.counter;
      state.raising = false;
      await store.saveState();
      begun = true;
    }
  };
  if (options.reconcile && !options.simulate) {
    await begin();
  }

  const entries = options.reconcile ? new Map<string, Entry>() : new Map(remembered);
  const { items, fresh } = match(entries, scan.files);
  const isRecent = (changedAt: number) => Math.abs(now().getTime() - changedAt) < QUIET_MS;
  const isQuiet = (file: VaultFile, entry: Entry | undefined) =>
    file.hash === entry?.hash || !isRecent(file.changedAt);

  // Las imágenes van delante: subir una cambia la nota, y su texto se manda ya con ella puesta.
  const pictures = new PictureIndex(scan.pictures);
  const visible = new Map(listing.notes.map(n => [n.id, n]));
  let uploaded = 0;
  await uploadPictures(
    items.list.flatMap(item => {
      const { entry, file } = item;
      const note = visible.get(item.id);
      return entry && !entry.born && file && note && isQuiet(file, entry) ? [{ item, note }] : [];
    }),
    {
      vault,
      api,
      index: pictures,
      now: now().getTime(),
      simulate: !!options.simulate,
      isRecent,
      save: async (item, change) => {
        item.entry = { ...item.entry!, ...change };
        entries.set(item.id, item.entry);
        if (!options.simulate) {
          await begin();
          await store.save(item.entry);
        }
      },
      problem: (path, why) => report.problems.push({ path, why, picture: true }),
      later: () => report.later++,
      uploaded: () => uploaded++,
    }
  );
  if (uploaded) {
    count('imágenes subidas', uploaded);
    listing = options.simulate ? listing : await api.list();
  }

  const listed = new Map(listing.notes.map(n => [n.id, n]));
  const inTrash = new Set(listing.trash);

  // Los enlaces se leen con las rutas de ahora y se escriben con las de después.
  const known = (id: string) => listed.has(id) || fresh.has(id);
  const before = new LinkIndex(scan.files.map(f => ({ path: f.path, id: items.find(f)?.id })));
  const folders = folderNames(listing, state.folders);

  const changed = listing.notes.filter(n => entries.get(n.id)?.rev !== n.rev).map(n => n.id);
  const remotes = new Map<string, RemoteNote>();
  for (let i = 0; i < changed.length; i += READ_AT_ONCE) {
    for (const note of await api.read(changed.slice(i, i + READ_AT_ONCE))) {
      if (note.rev === listed.get(note.id)?.rev) {
        remotes.set(note.id, note);
      }
    }
  }
  const remoteOf = (entry: Entry | undefined, note: ListedNote): RemoteNote | undefined =>
    entry && entry.rev === note.rev ? entry : remotes.get(note.id);

  /** `adopted`: su nota, si no hay nada apuntado. `asNew`: subirá otra vez, como otra nota. */
  const read = (
    item: Item,
    file: VaultFile,
    { adopted, asNew }: { adopted?: RemoteNote; asNew?: boolean } = {}
  ): Reading => {
    const { entry } = item;
    const ours = !!file.id || (!!entry && !entry.born);
    const body = ours ? withoutImages(file.body) : file.body;
    let memory: PictureMemory = { content: '', images: [], pictures: [], waiting: [] };
    if (adopted) {
      const { content, images } = adopted;
      const waiting = pictureTokens(content);
      const old = remembered.get(item.id);
      const copies = copiesIn(body, images, pictures, file.path);
      // Con --reconciliar solo se cree lo que se apuntó; el orden, cuando no hay nada apuntado.
      const pairs =
        old && !old.born
          ? [...copies, ...knownPictures(old, pictures, file.path, body)]
          : pairPictures(body, content, copies);
      memory = { content, images, pictures: pairs, waiting };
    } else if (entry) {
      memory = pictureMemory(entry, pictures, file.path, body);
      memory = asNew
        ? { ...memory, images: [], pictures: [] }
        : { ...memory, pictures: [...memory.pictures, ...(item.found ?? [])] };
    }
    const linkMemory = {
      ...memory,
      links: new Map(entry?.links),
      open: entry?.open ?? [],
    };
    const text = fromVaultBody(body, linkMemory, known, target => before.resolve(target));
    const top = topOf(file.path);
    const same = entry && top === topOf(entry.path);
    let folder: Folder = same ? entry.folder : folders.find(top);
    let outside: string | undefined;
    if (!same && top && pathKey(top) === pathKey(IMAGES_FOLDER)) {
      outside = IN_IMAGES;
    } else if (!same && listing.scope === 'folders' && typeof folder !== 'number') {
      outside = OUTSIDE;
    }
    if (outside && entry) {
      folder = entry.folder;
    }
    if (text.waiting.length) {
      withLocal.add(file.path);
    }
    return { ...text, body, title: titleOf(file, item.id, entry), folder, outside };
  };

  const taken = new Set([...scan.files.map(f => f.path), ...scan.skipped].map(pathKey));
  const freePath = (folder: string, stem: string, id: string): string => {
    for (let n = 1; ; n++) {
      const end = n === 1 ? '' : n === 2 ? ` (${id.slice(0, 8)})` : ` (${id})${'_'.repeat(n - 3)}`;
      const path = `${folder ? folder + '/' : ''}${stem}${end}.md`;
      if (!taken.has(pathKey(path))) {
        taken.add(pathKey(path));
        return path;
      }
    }
  };
  const pathIn = (folderIds: number[], note: ListedNote): string =>
    freePath(folderIds.length ? folders.name(folderIds[0]) : '', note.file, note.id);

  const isSkipped = (path: string) =>
    scan.skipped.some(s => path === s || path.startsWith(s + '/'));

  // Primero se decide todo; hasta no saber dónde acaba cada archivo no se pueden escribir enlaces.
  const plans: (() => Job | undefined)[] = [];
  const vanished: Item[] = [];
  const missing: { item: Item; note: ListedNote }[] = [];

  const plan = (item: Item) => {
    const { id, entry, file } = item;
    const note = listed.get(id);
    item.path = file?.path;
    if (file ? !isQuiet(file, entry) : entry && isSkipped(entry.path)) {
      report.later++;
      return;
    }
    if (!entry && file) {
      planUnknown(item, file, note);
      return;
    }
    if (!entry) {
      return;
    }
    if (entry.born && !note && !inTrash.has(id)) {
      // Se apuntó, pero no llegó a crearse.
      plans.push(() => (file ? createJob(item, file, read(item, file)) : forgetJob(entry)));
      return;
    }
    const remoteNote = note && remoteOf(entry, note);
    if (note && !remoteNote) {
      report.later++;
      return;
    }
    // Que una imagen haya subido no es un cambio de nadie: se compara como si ya estuviera puesta.
    const placed = <T extends { content: string }>(text: T): T =>
      item.found ? { ...text, content: placePictures(text.content, item.found) } : text;
    const base = placed(entry);
    let remote: Remote;
    if (note && remoteNote) {
      const theirs = placed(remoteNote);
      const edited = theirs.title !== base.title || theirs.content !== base.content;
      remote = { is: 'here', edited, note: theirs, folderIds: note.folderIds };
    } else {
      remote = { is: inTrash.has(id) || listing.scope === 'all' ? 'gone' : 'unseen' };
    }
    const reading = file && read(item, file);
    const verdict = decide(base, reading, remote);
    switch (verdict.do) {
      case 'forget':
        plans.push(() => forgetJob(entry));
        break;
      case 'leave':
        problem(file!.path, 'esta llave ya no ve su nota');
        break;
      case 'trash-note':
        missing.push({ item, note: note! });
        break;
      case 'restore-file':
        item.path = pathIn(note!.folderIds, note!);
        plans.push(() => downloadJob(item, note!, remoteNote!));
        break;
      case 'trash-file':
      case 'new-note':
        if (!inTrash.has(id)) {
          vanished.push(item);
        }
        if (verdict.do === 'trash-file') {
          plans.push(() => (held.has(id) ? undefined : trashFileJob(item, file!)));
        } else {
          plans.push(() => {
            const next: Item = { id: randomUUID(), file, path: file!.path };
            const mine = () => read(item, file!, { asNew: true });
            return held.has(id) ? undefined : createJob(next, file!, mine(), entry);
          });
        }
        break;
      case 'keep':
        if (verdict.conflict) {
          // Gana Olympus tal como está; en la próxima pasada ya se le ponen las imágenes.
          verdict.note = { ...verdict.note, content: remoteNote!.content };
        } else if (verdict.note.content !== remoteNote!.content) {
          verdict.send.content = verdict.note.content;
        }
        planKept(item, file!, reading!, verdict, note!, remoteNote!);
    }
  };

  /** Archivo sin nada apuntado: nuevo, o de una nota que el programa no recuerda. */
  const planUnknown = (item: Item, file: VaultFile, note: ListedNote | undefined) => {
    const isNew = fresh.has(item.id);
    if (isNew) {
      plans.push(() => createJob(item, file, read(item, file)));
      return;
    }
    if (!note) {
      problem(
        file.path,
        inTrash.has(item.id)
          ? 'su nota está en la papelera de Olympus: quita olympus_id para subirlo como nueva'
          : 'su nota no está en Olympus o la llave no la ve'
      );
      return;
    }
    const remoteNote = remoteOf(undefined, note);
    if (!remoteNote) {
      report.later++;
      return;
    }
    const reading = read(item, file, { adopted: remoteNote });
    const { folder } = reading;
    const same = reading.title === remoteNote.title && reading.content === remoteNote.content;
    const verdict: Kept = {
      do: 'keep',
      note: remoteNote,
      folder:
        typeof folder === 'number' && note.folderIds.includes(folder)
          ? folder
          : (note.folderIds[0] ?? null),
      send: {},
      conflict: !same,
      titleFromOlympus: reading.title !== remoteNote.title,
      movedInOlympus: true,
    };
    planKept(item, file, { ...reading, outside: undefined }, verdict, note, remoteNote);
  };

  const planKept = (
    item: Item,
    file: VaultFile,
    reading: Reading,
    verdict: Kept,
    note: ListedNote,
    remoteNote: RemoteNote
  ) => {
    const tooBig = limits(verdict.note.title, verdict.note.content);
    if (tooBig && Object.keys(verdict.send).length) {
      problem(file.path, tooBig);
      return;
    }
    if (reading.outside) {
      problem(file.path, reading.outside);
    }
    const parts = file.path.split('/');
    const here = topOf(file.path) ?? '';
    const there = typeof verdict.folder === 'number' ? folders.name(verdict.folder) : '';
    const moved =
      !reading.outside && typeof verdict.folder !== 'string' && pathKey(there) !== pathKey(here);
    if (moved || verdict.titleFromOlympus) {
      const inner = moved && verdict.movedInOlympus ? [] : parts.slice(1, -1);
      const folder = [moved ? there : here, ...inner].filter(Boolean).join('/');
      const stem = verdict.titleFromOlympus ? note.file : stemOf(file.path);
      const wanted = `${folder ? folder + '/' : ''}${stem}.md`;
      // Solo cambian mayúsculas: vale, si no hay otro archivo con ese nombre exacto.
      const sameName =
        pathKey(wanted) === pathKey(file.path) &&
        !scan.skipped.includes(wanted) &&
        !scan.files.some(f => f !== file && f.path === wanted);
      item.path = sameName ? wanted : freePath(folder, stem, item.id);
    }
    plans.push(() => keepJob(item, file, reading, verdict, note, remoteNote));
  };

  const held = new Set<string>();
  items.list.forEach(plan);
  if (vanished.length > MANY && !options.confirmDeletes) {
    vanished.forEach(item => {
      held.add(item.id);
      problem(item.file!.path, 'su nota ya no está en Olympus: falta --confirmar-borrados');
    });
  }
  const newNotes = listing.notes.filter(n => !entries.has(n.id) && !items.has(n.id));
  const created = (n: ListedNote) => remotes.get(n.id)?.created ?? '';
  for (const note of newNotes.sort((a, b) => (created(a) < created(b) ? -1 : 1))) {
    const remoteNote = remotes.get(note.id);
    if (!remoteNote) {
      report.later++;
      continue;
    }
    const item: Item = { id: note.id, path: pathIn(note.folderIds, note) };
    items.list.push(item);
    plans.push(() => downloadJob(item, note, remoteNote));
  }
  if (missing.length > MANY && !options.confirmDeletes) {
    missing.forEach(({ item }) =>
      problem(item.entry!.path, 'falta su archivo: para borrarla, --confirmar-borrados')
    );
  } else {
    missing.forEach(({ item, note }) => plans.push(() => trashNoteJob(item, note)));
  }

  const after = new LinkIndex(
    items.list.filter(i => i.path).map(i => ({ path: i.path!, id: known(i.id) ? i.id : undefined }))
  );
  const pathOf = new Map(items.list.filter(i => i.path).map(i => [i.id, i.path!]));
  const nameOf = (id: string) => {
    const name = remotes.get(id)?.title || entries.get(id)?.title;
    return name?.trim() ? name : titleOfPath(pathOf.get(id)!, id);
  };

  /** Sigue llevando a su nota, o la nota ya no se ve y no hay nada mejor que poner. */
  const stillLeads = (link: string, id: string) => {
    const target = after.resolve(link);
    return target === id || (target === undefined && !pathOf.has(id));
  };

  /** Enseña lo mismo que antes, aunque el archivo cambie de sitio. */
  const stillShows = (token: string, from: string | undefined, to: string) => {
    const target = pictureTarget(token)!;
    const there = pictures.find(target, to);
    return from === undefined ? there !== undefined : there === pictures.find(target, from);
  };

  /** El archivo que tiene que quedar, y si hace falta escribirlo. */
  const compose = (
    note: RemoteNote,
    folderIds: number[],
    path: string,
    file: VaultFile | undefined,
    reading: Reading | undefined,
    entry: Entry | undefined,
    keep: string[]
  ) => {
    const sameText = !!reading && reading.content === note.content;
    let body = reading?.body ?? '';
    let links = reading?.links ?? new Map<string, string>();
    let shownAs = reading?.pictures ?? [];
    let waiting = reading?.waiting ?? [];
    const present = new Set(note.images.map(i => i.id));
    const lowered = [...links].map(([link, id]) => [link, id.toLowerCase()] as const);
    if (
      !sameText ||
      lowered.some(([link, id]) => !stillLeads(link, id)) ||
      linkedIds(body).some(id => pathOf.has(id)) ||
      shownAs.some(([token]) => !stillShows(token, file?.path, path)) ||
      markedIds(body).some(id => present.has(id))
    ) {
      const old = [...lowered, ...(entry?.links ?? [])];
      const inFile = new Set(shownAs.map(([, id]) => id));
      const past = entry ? knownPictures(entry, pictures, file?.path ?? path) : [];
      const before = past.filter(([, id]) => !inFile.has(id));
      const oldPictures = [...shownAs, ...before].filter(([token]) =>
        stillShows(token, file?.path, path)
      );
      const linkOf = (id: string) => {
        const used = old.find(([link, to]) => to.toLowerCase() === id && stillLeads(link, id));
        const target = pathOf.get(id);
        return used?.[0] ?? (target && known(id) ? linkTo(target, nameOf(id)) : undefined);
      };
      const made = toVaultBody(note.content, linkOf, note.images, oldPictures);
      ({ body, links, pictures: shownAs } = made);
      if (!sameText) {
        const known = entry ? (entry.waiting ?? pictureTokens(entry.content)) : [];
        const expected = new Set([...waiting, ...known]);
        waiting = [...new Set(pictureTokens(note.content))].filter(t => expected.has(t));
      }
    }
    const marked = new Set(markedIds(note.content));
    const inText = new Set(shownAs.map(([, id]) => id));
    const loose = note.images.filter(i => !inText.has(i.id));
    const names = folderIds.map(id => folders.title(id));
    const shown = JSON.stringify([note.color, names.length > 1 ? names : [], loose.map(i => i.id)]);
    const fromName = titleOfPath(path, note.id);
    const extras: Block[] = (file?.extras ?? []).filter(
      b => !OUR_EXTRAS.includes(b.key) || keep.includes(b.key)
    );
    const property = fromName === note.title ? undefined : note.title;
    const text = writeFile({ ...note, images: loose }, property, names, extras, body);
    const rewrite =
      !file ||
      (text !== file.text &&
        (file.id !== note.id ||
          (file.title ?? fromName) !== note.title ||
          shown !== entry?.shown ||
          body !== reading?.body));
    return {
      text,
      rewrite,
      entry: {
        id: note.id,
        rev: note.rev,
        path,
        title: note.title,
        content: note.content,
        color: note.color,
        created: note.created,
        images: note.images,
        folderIds,
        titleProperty: rewrite ? property : file.title,
        links: [...links],
        open: sameText ? reading.open : [],
        pictures: shownAs,
        waiting,
        uploads: (entry?.uploads ?? []).map(
          (u): Upload => (marked.has(u.id) ? { ...u, step: 'placed' } : u)
        ),
        rejected: entry?.rejected,
        keep,
        shown,
      },
    };
  };

  const triedImages = new Set<string>();
  /** Solo las que el archivo enseña: de las que puso la persona ya está su original. */
  const lacking = (note: RemoteNote, text: string) =>
    note.images.filter(i => !scan.images.has(imageFile(i)) && text.includes(imageFile(i)));
  const bringImages = async (note: RemoteNote, text: string) => {
    for (const image of lacking(note, text)) {
      const name = imageFile(image);
      if (!triedImages.has(name)) {
        triedImages.add(name);
        const bytes = await api.image(image.id);
        if (bytes) {
          await begin();
          await vault.create(`${IMAGES_FOLDER}/${name}`, bytes);
        }
      }
    }
  };

  const forgetJob = (entry: Entry): Job => ({
    kinds: [],
    path: entry.path,
    run: () => store.forget(entry.id),
  });

  const downloadJob = (item: Item, note: ListedNote, remoteNote: RemoteNote): Job => ({
    kinds: ['bajadas'],
    path: item.path!,
    run: async () => {
      const folder = note.folderIds[0] ?? null;
      const keep = item.entry?.keep ?? [];
      for (;;) {
        const made = compose(
          remoteNote,
          note.folderIds,
          item.path!,
          undefined,
          undefined,
          item.entry,
          keep
        );
        await bringImages(remoteNote, made.text);
        await begin();
        if (await vault.create(item.path!, made.text)) {
          await store.save({ ...made.entry, folder, hash: hashOf(made.text) });
          return;
        }
        // Alguien acaba de poner otro archivo ahí.
        item.path = pathIn(note.folderIds, note);
      }
    },
  });

  const trashNoteJob = (item: Item, note: ListedNote): Job => ({
    kinds: ['a la papelera de Olympus'],
    path: item.entry!.path,
    run: async () => {
      const entry = item.entry!;
      // Si ya estaba al mirar, es de otra nota; si acaba de aparecer, puede ser el suyo.
      const another = scan.files.some(f => f.path === entry.path);
      if (!another && (await vault.exists(entry.path))) {
        report.later++;
        return;
      }
      await begin();
      try {
        await api.trash(entry.id, note.rev);
      } catch (error) {
        if (!(error instanceof Refused) || error.code !== 'NOTE_SHARED') {
          throw error;
        }
        problem(entry.path, 'otra persona ve esta nota: bórrala desde Olympus');
        item.path = pathIn(note.folderIds, note);
        const kept = remoteOf(entry, note)!;
        await downloadJob(item, note, kept).run();
        return;
      }
      await store.forget(entry.id);
    },
  });

  const trashFileJob = (item: Item, file: VaultFile): Job => ({
    kinds: ['a la papelera de la bóveda'],
    path: file.path,
    run: async () => {
      await begin();
      if (await vault.trash(file.path, file.hash)) {
        await store.forget(item.id);
      } else {
        report.later++;
      }
    },
  });

  const madeFolders = new Map<string, number>();
  const folderId = async (folder: Folder): Promise<number | null> => {
    if (typeof folder !== 'string') {
      return folder;
    }
    const key = pathKey(folder);
    if (!madeFolders.has(key)) {
      await begin();
      madeFolders.set(key, await api.folder(folder.normalize('NFC')));
    }
    return madeFolders.get(key)!;
  };

  /** Una nota escrita en Obsidian. `replaced` es la que había antes en ese archivo, ya borrada. */
  const createJob = (
    item: Item,
    file: VaultFile,
    reading: Reading,
    replaced?: Entry
  ): Job | undefined => {
    const why = reading.outside ?? limits(reading.title, reading.content);
    if (why) {
      problem(file.path, why);
      return undefined;
    }
    if (options.simulate) {
      const paths = reading.waiting.map(t => pictures.find(pictureTarget(t)!, file.path));
      const ready = new Set(paths.filter(path => path !== undefined));
      if (ready.size) {
        count('imágenes subidas', ready.size);
      }
      if (!paths.includes(undefined)) {
        withLocal.delete(file.path);
      }
    }
    return {
      kinds: ['subidas'],
      path: file.path,
      run: async () => {
        const { title, content, links, open, waiting } = reading;
        const folder = await folderId(reading.folder);
        const owned = file.extras.map(b => b.key).filter(key => OUR_EXTRAS.includes(key));
        // Si el archivo ya llevaba un id, esas propiedades las puso el programa.
        const keep = replaced?.keep ?? item.entry?.keep ?? (file.id ? [] : owned);
        const entry: Entry = {
          id: item.id,
          rev: '',
          born: true,
          was: replaced?.id ?? item.entry?.was,
          path: file.path,
          title,
          content,
          color: null,
          created: '',
          images: [],
          folderIds: folder === null ? [] : [folder],
          folder,
          titleProperty: file.title,
          links: [...links],
          open,
          waiting,
          keep,
          shown: '',
        };
        await begin();
        await store.save(entry);
        if (replaced) {
          await store.forget(replaced.id);
        }
        try {
          await api.create(item.id, { title, content, folderId: folder });
        } catch (error) {
          if (error instanceof Refused) {
            await store.forget(item.id);
          }
          throw error;
        }
        const [note] = await api.read([item.id]);
        if (!note || note.title !== title || note.content !== content) {
          report.later++;
          return;
        }
        const made = compose(note, entry.folderIds, file.path, file, reading, undefined, keep);
        await begin();
        if (await vault.replace(file.path, file.hash, made.text)) {
          await store.save({ ...made.entry, folder, hash: hashOf(made.text) });
          again ||= waiting.length > 0;
        } else {
          report.later++;
        }
      },
    };
  };

  const keepJob = (
    item: Item,
    file: VaultFile,
    reading: Reading,
    verdict: Kept,
    listedNote: ListedNote,
    remoteNote: RemoteNote
  ): Job | undefined => {
    const { entry } = item;
    const path = item.path!;
    const { send, conflict } = verdict;
    const keep = entry?.keep ?? [];
    const final = { ...remoteNote, ...verdict.note, images: remoteNote.images };
    const sends = Object.keys(send).length > 0;
    const folderIdsAfter = (to: number | null) =>
      send.move
        ? [
            ...new Set([
              ...listedNote.folderIds.filter(id => id !== entry!.folder),
              ...(to === null ? [] : [to]),
            ]),
          ].sort((a, b) => a - b)
        : listedNote.folderIds;
    const planned = compose(final, listedNote.folderIds, path, file, reading, entry, keep);
    const writes = conflict || planned.rewrite || path !== file.path;
    const lacksImage = lacking(final, writes ? planned.text : file.text).length > 0;
    // Con la llave limitada el archivo puede estar donde no toca: se recuerda dónde debería.
    const remembered = reading.outside && entry ? entry.path : path;
    const nothingNew =
      entry &&
      !entry.born &&
      !entry.copy &&
      entry.rev === listedNote.rev &&
      entry.path === remembered &&
      entry.titleProperty === planned.entry.titleProperty &&
      entry.shown === planned.entry.shown &&
      memoryOf(entry) === memoryOf(planned.entry);
    if (!sends && !writes && !lacksImage && nothingNew) {
      return undefined;
    }

    const kinds: Kind[] = [];
    if (sends) {
      kinds.push('cambiadas en Olympus');
    }
    if (conflict) {
      kinds.push('con dos versiones');
    } else if (writes) {
      kinds.push('cambiadas en la bóveda');
    }
    return {
      kinds,
      path: file.path,
      run: async () => {
        let base = entry;
        let folderIds = listedNote.folderIds;
        let folder = verdict.folder as number | null;
        if (sends && entry) {
          folder = send.move ? await folderId(verdict.folder) : folder;
          folderIds = folderIdsAfter(folder);
          await begin();
          final.rev = await api.change(item.id, {
            rev: listedNote.rev,
            ...(send.title !== undefined && { title: send.title }),
            ...(send.content !== undefined && { content: send.content }),
            ...(send.move && { move: { from: entry.folder, to: folder } }),
          });
          // Lo que ya está en Olympus deja de contar como cambio, aunque lo de después se corte.
          base = {
            ...entry,
            ...(send.title !== undefined && { title: send.title }),
            // Si es el de Olympus con las imágenes puestas, lo del archivo sigue como estaba.
            ...(send.content !== undefined &&
              send.content === reading.content && {
                content: send.content,
                links: [...reading.links],
                open: reading.open,
                pictures: reading.pictures,
                waiting: reading.waiting,
              }),
            ...(send.move && { folder }),
          };
          await store.save(base);
        }
        const made = compose(final, folderIds, path, file, reading, entry, keep);
        await bringImages(final, conflict || made.rewrite ? made.text : file.text);
        if (conflict) {
          await begin();
          await saveMine(item, file, base, remoteNote, folder);
        }
        const rewrites = conflict || made.rewrite;
        if (rewrites) {
          await begin();
          if (!(await vault.replace(file.path, file.hash, made.text))) {
            report.later++;
            return;
          }
        }
        if (path !== file.path) {
          await begin();
          if (!(await vault.move(file.path, path))) {
            report.later++;
            return;
          }
          await dropEmptyFolders(file.path);
        }
        const hash = rewrites ? hashOf(made.text) : file.hash;
        await store.save({ ...made.entry, path: remembered, folder, hash });
        again ||= !entry && made.entry.waiting.length > 0;
      },
    };
  };

  /** Lo de Obsidian, a un archivo aparte que subirá como nota nueva. Al reintentar, es el mismo. */
  const saveMine = async (
    item: Item,
    file: VaultFile,
    entry: Entry | undefined,
    remoteNote: RemoteNote,
    folder: number | null
  ) => {
    if (entry?.copy?.hash === file.hash && (await vault.exists(entry.copy.path))) {
      return;
    }
    // El título puesto a mano en las propiedades es parte de lo escrito; el del archivo ya va en el nombre.
    const typed = file.title !== (entry ? entry.titleProperty : remoteNote.title);
    const text = copyFile(file, entry?.keep ?? [], typed ? file.title : undefined);
    const dir = file.path.slice(0, file.path.lastIndexOf('/') + 1);
    for (let n = 1; ; n++) {
      const copy = `${dir}${stemOf(file.path)} (tu versión ${stamp(now())}${n > 1 ? ` ${n}` : ''}).md`;
      if (await vault.exists(copy)) {
        continue;
      }
      // Sin nada apuntado, la base es un texto que no es el de ninguno: seguirá siendo conflicto.
      const base = entry ?? {
        ...compose(remoteNote, [], file.path, undefined, undefined, undefined, []).entry,
        content: `${remoteNote.content}\0`,
        folder,
      };
      await store.save({ ...base, rev: '', copy: { path: copy, hash: file.hash } });
      if (await vault.create(copy, text)) {
        return;
      }
    }
  };

  const dropEmptyFolders = async (path: string) => {
    for (let at = path; at.includes('/'); ) {
      at = at.slice(0, at.lastIndexOf('/'));
      await vault.dropEmpty(at);
    }
  };

  scan.skipped.forEach(path => problem(path, 'es un enlace o no es texto: no se toca'));
  for (const build of plans) {
    const job = build();
    if (!job) {
      continue;
    }
    if (!options.simulate) {
      const later = report.later;
      try {
        await job.run();
      } catch (error) {
        if (!(error instanceof Refused)) {
          throw error;
        }
        if (error.code === 'NOTE_CHANGED' || error.status === 404) {
          report.later++;
        } else {
          problem(job.path, error.code === 'OUT_OF_REACH' ? OUTSIDE : error.message);
          continue;
        }
      }
      if (report.later > later) {
        continue;
      }
    }
    job.kinds.forEach(kind => count(kind));
  }
  report.localImages = withLocal.size;

  if (!options.simulate) {
    state.folders = listing.folders.map(g => [g.id, g.file]);
    state.last = {
      at: now().toISOString(),
      summary: summary(report),
      problems: report.problems,
    };
    await store.saveState();
  }
  return { report, again };
}

const memoryOf = ({ links, open, pictures, waiting, uploads }: Omit<Entry, 'folder' | 'hash'>) =>
  JSON.stringify([links, open, pictures ?? [], waiting, uploads ?? []]);

/** Qué archivo es de qué nota. */
function match(entries: Map<string, Entry>, files: VaultFile[]) {
  const owner = new Map<VaultFile, Item>();
  const byPath = new Map(files.map(f => [f.path, f]));
  const list: Item[] = [];
  const pathOwners = new Set([...entries.values()].filter(e => !e.born).map(e => e.path));
  const claim = (item: Item) => {
    list.push(item);
    if (item.file) {
      owner.set(item.file, item);
    }
  };
  const all = [...entries.values()];
  // Una a medio crear todavía no tiene su id en el archivo: solo se conoce por la ruta.
  for (const entry of all.filter(e => e.born)) {
    const file = byPath.get(entry.path);
    const free = file && (file.id === entry.id || !pathOwners.has(entry.path));
    const moved = files.find(f => f.id && [entry.id, entry.was].includes(f.id) && !owner.has(f));
    claim({ id: entry.id, entry, file: free && !owner.has(file) ? file : moved });
  }
  const withId = new Map<string, VaultFile[]>();
  for (const file of files) {
    if (file.id && !owner.has(file)) {
      withId.set(file.id, [...(withId.get(file.id) ?? []), file]);
    }
  }
  for (const entry of all.filter(e => !e.born)) {
    const own = withId.get(entry.id) ?? [];
    const there = byPath.get(entry.path);
    const file =
      own.find(f => f.path === entry.path) ??
      own[0] ??
      // Se le ha quitado la propiedad, pero sigue en su sitio.
      (there && !there.id && !owner.has(there) ? there : undefined);
    claim({ id: entry.id, entry, file });
  }
  const fresh = new Set<string>();
  const seen = new Set(list.map(i => i.id));
  for (const file of files) {
    if (!owner.has(file)) {
      // Una copia de un archivo lleva el mismo id: es una nota nueva.
      const isNew = !file.id || seen.has(file.id);
      const id = isNew ? randomUUID() : file.id!;
      if (isNew) {
        fresh.add(id);
      }
      seen.add(id);
      claim({ id, file });
    }
  }
  return {
    fresh,
    items: { list, find: (file: VaultFile) => owner.get(file), has: (id: string) => seen.has(id) },
  };
}

function titleOf(file: VaultFile, id: string, entry: Entry | undefined): string {
  if (!entry) {
    return file.title ?? titleOfPath(file.path, file.id);
  }
  if (file.title !== undefined && file.title !== entry.titleProperty) {
    return file.title;
  }
  const renamed = stemOf(file.path).normalize('NFC') !== stemOf(entry.path).normalize('NFC');
  return renamed ? titleOfPath(file.path, id) : entry.title;
}

function folderNames(listing: Listing, old: [number, string][]) {
  const byId = new Map(listing.folders.map(g => [g.id, g]));
  const byName = new Map(listing.folders.map(g => [pathKey(g.file), g.id]));
  // Una carpeta renombrada en Olympus todavía tiene aquí el nombre de antes.
  old.filter(([id]) => byId.has(id)).forEach(([id, name]) => byName.set(pathKey(name), id));
  return {
    name: (id: number) => byId.get(id)?.file ?? '',
    title: (id: number) => byId.get(id)?.name ?? '',
    find: (name: string | undefined): Folder =>
      name === undefined ? null : (byName.get(pathKey(name)) ?? name),
  };
}

function limits(title: string, content: string): string | undefined {
  if (title.length > 200) {
    return 'el título pasa de 200 letras';
  }
  if (content.length > 50_000) {
    return 'el texto pasa de 50.000 letras';
  }
  return (title + content).includes('\0') ? 'tiene un carácter que Olympus no admite' : undefined;
}

function stamp(date: Date): string {
  const two = (n: number) => String(n).padStart(2, '0');
  const day = [date.getFullYear(), two(date.getMonth() + 1), two(date.getDate())].join('-');
  return `${day} ${two(date.getHours())}${two(date.getMinutes())}${two(date.getSeconds())}`;
}

/** Sin títulos ni textos: es lo que queda en el registro del sistema. */
export function summary(report: Report): string {
  const parts = Object.entries(report.counts).map(
    ([kind, n]) =>
      `${n} ${n === 1 ? kind.replace(/^(subida|bajada|cambiada)s/, '$1').replace('imágenes subidas', 'imagen subida') : kind}`
  );
  if (report.later) {
    parts.push(`${report.later} para la próxima pasada`);
  }
  if (report.localImages) {
    parts.push(`${report.localImages} con imágenes sin subir (mira: estado)`);
  }
  const stuck = report.problems.filter(p => !p.picture).length;
  if (stuck) {
    parts.push(`${stuck} sin sincronizar (mira: estado)`);
  }
  return parts.join(', ') || 'Todo al día';
}
