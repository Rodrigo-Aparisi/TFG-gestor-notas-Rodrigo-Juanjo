/** Qué hacer con una nota, a partir de lo último que se sabía, el archivo y Olympus. Sin tocar nada. */

export interface Text {
  title: string;
  content: string;
}
/** `null` es sin carpeta; un texto, una carpeta de la bóveda que Olympus todavía no tiene. */
export type Folder = number | string | null;
export interface Known extends Text {
  folder: number | null;
}
export type Remote =
  | { is: 'here'; edited: boolean; note: Text; folderIds: number[] }
  /** En la papelera o borrada del todo. */
  | { is: 'gone' }
  /** Fuera del alcance de la llave: no se sabe nada de ella. */
  | { is: 'unseen' };

export type Verdict =
  | { do: 'forget' | 'leave' | 'trash-note' | 'restore-file' | 'trash-file' | 'new-note' }
  | {
      do: 'keep';
      note: Text;
      folder: Folder;
      /** Lo que hay que mandar a Olympus. */
      send: { title?: string; content?: string; move?: boolean };
      /** Los dos cambiaron lo mismo: gana Olympus y lo del archivo se guarda aparte. */
      conflict: boolean;
      titleFromOlympus: boolean;
      movedInOlympus: boolean;
    };

export function decide(
  known: Known,
  file: (Text & { folder: Folder }) | undefined,
  remote: Remote
): Verdict {
  if (!file) {
    if (remote.is !== 'here') {
      return { do: 'forget' };
    }
    // Editar gana a borrar.
    return { do: remote.edited ? 'restore-file' : 'trash-note' };
  }
  const mine = {
    title: file.title !== known.title,
    content: file.content !== known.content,
  };
  if (remote.is === 'unseen') {
    return { do: 'leave' };
  }
  if (remote.is === 'gone') {
    return { do: mine.title || mine.content ? 'new-note' : 'trash-file' };
  }
  const { note, folderIds } = remote;
  const clash = (key: keyof Text) =>
    mine[key] && note[key] !== known[key] && note[key] !== file[key];
  const conflict = clash('title') || clash('content');
  const pick = (key: keyof Text) => (mine[key] && !conflict ? file[key] : note[key]);
  const final = { title: pick('title'), content: pick('content') };

  const movedInOlympus =
    known.folder === null ? folderIds.length > 0 : !folderIds.includes(known.folder);
  const alreadyThere = typeof file.folder === 'number' && folderIds.includes(file.folder);
  const folder = movedInOlympus && !alreadyThere ? (folderIds[0] ?? null) : file.folder;
  return {
    do: 'keep',
    note: final,
    folder,
    send: {
      ...(final.title !== note.title && { title: final.title }),
      ...(final.content !== note.content && { content: final.content }),
      ...(!movedInOlympus && folder !== known.folder && { move: true }),
    },
    conflict,
    titleFromOlympus: final.title !== file.title,
    movedInOlympus,
  };
}
