import { Pool, PoolClient } from 'pg';
import { MediaKind, MediaRow, visibleAttachments } from '../media/registry';
import { REMINDERS_OF_USER } from '../reminders/service';
import { Template, TEMPLATES_OF_USER } from '../templates/service';
import { withTransaction } from '../utils/db';
import { PathBook, safeName } from './names';
import {
  linkedBody,
  noteFile,
  templateFile,
  noteName,
  NoteProperties,
  placedImages,
} from './noteFile';
import { ExportReminder, reminderLines } from './reminderList';
import { Segment, Spool } from './spool';

const PAGE = 100;

export interface ExportImage {
  kind: MediaKind;
  noteId: string;
  attachmentId: string;
  path: string;
}
export interface TextEntry {
  path: string;
  modified: Date;
  text: Segment;
}
/** Todo lo que irá en la copia. El texto está en disco; quien lo recibe cierra `spools`. */
export interface Snapshot {
  notes: TextEntry[];
  templates: TextEntry[];
  reminders: Segment;
  manifest: Segment;
  images: ExportImage[];
  text: Spool;
  json: Spool;
}

interface Folder {
  id: number;
  name: string;
  color: string | null;
}
interface Row extends Omit<NoteProperties, 'folders'> {
  /** El principio del texto, solo si no tiene título. */
  start: string | null;
  trashed?: boolean;
  /** Solo en las propias. */
  folderIds?: number[];
}
interface GroupRow extends Row {
  groupId: string;
  group: string;
}
interface Item extends Row {
  groupId?: string;
  table: 'notes' | 'group_notes';
  path: string;
  name: string;
  /** De id a ruta. */
  images: Map<string, string>;
}

const START = String.raw`CASE WHEN n.title !~ '\S' THEN left(n.content,2000) END AS start`;
const OWN = `SELECT n.id, n.title, ${START}, n.color, n.is_deleted AS trashed,
    n.is_pinned IS TRUE AS pinned, n.created_at AS created, n.updated_at AS updated,
    ARRAY(SELECT g.id FROM note_group_items i JOIN note_groups g ON g.id=i.group_id AND g.user_id=$1
      WHERE i.note_id=n.id ORDER BY g.position,g.id) AS "folderIds"
  FROM notes n WHERE n.user_id=$1 ORDER BY n.created_at,n.id`;
// Lo mismo que enseña `sharedNoteProjection`: ni carpetas, ni fijada, ni las fechas de la nota.
const SHARED = `SELECT n.id, n.title, ${START}, n.color, u.username AS author, sn.created_at AS shared
  FROM notes n JOIN shared_notes sn ON sn.note_id=n.id JOIN users u ON u.id=sn.owner_id
  WHERE sn.shared_with_id=$1 AND n.is_deleted IS FALSE AND sn.owner_id=n.user_id
  ORDER BY sn.created_at,n.id`;
const GROUP = `SELECT n.id, n.title, ${START}, n.color, n.is_pinned IS TRUE AS pinned,
    coalesce(u.username,'Cuenta eliminada') AS author, n.created_at AS created,
    n.updated_at AS updated, g.id AS "groupId", g.name AS "group"
  FROM group_notes n JOIN group_members m ON m.group_id=n.group_id AND m.user_id=$1
  JOIN user_groups g ON g.id=n.group_id LEFT JOIN users u ON u.id=n.user_id
  ORDER BY g.created_at,g.id,n.created_at,n.id`;

const kindOf = (item: Item): MediaKind => (item.table === 'notes' ? 'notes' : 'group-notes');

/** Reparte una ruta a cada nota, con todas las carpetas primero. */
function place(folders: Folder[], own: Row[], shared: Row[], group: GroupRow[]): Item[] {
  const book = new PathBook();
  const folderPath = new Map(
    folders.map(f => [f.id, book.take('Notas', safeName(f.name, 'Carpeta'))])
  );
  const groupPath = new Map<string, string>();
  for (const row of group) {
    if (!groupPath.has(row.groupId)) {
      groupPath.set(row.groupId, book.take('Grupos', safeName(row.group, 'Grupo')));
    }
  }
  const titles = new Map([...own, ...shared, ...group].map(row => [row.id, row.title]));
  const item = (row: Row, folder: string, table: Item['table'] = 'notes'): Item => {
    const name = noteName({ title: row.title, content: row.start ?? '' }, id => titles.get(id));
    return {
      ...row,
      table,
      name,
      path: book.take(folder, safeName(name, 'Nota'), '.md'),
      images: new Map(),
    };
  };
  return [
    ...own.map(row =>
      item(row, row.trashed ? 'Papelera' : (folderPath.get(row.folderIds![0]) ?? 'Notas'))
    ),
    ...shared.map(row => item(row, 'Compartidas conmigo')),
    ...group.map(row => item(row, groupPath.get(row.groupId)!, 'group_notes')),
  ];
}

/** Las imágenes que esa cuenta puede ver hoy, con las mismas reglas que la web. */
async function findImages(
  client: PoolClient,
  user: string,
  now: Date,
  items: Item[],
  limit?: AbortSignal
): Promise<(ExportImage & { bytes: number })[]> {
  const { rows } = await client.query<{ id: string }>(
    `SELECT note_id AS id FROM note_attachments WHERE note_id=ANY($1::uuid[])
     UNION SELECT note_id FROM group_note_attachments WHERE note_id=ANY($1::uuid[])`,
    [items.map(item => item.id)]
  );
  const withImages = new Set(rows.map(row => row.id));
  const found: (ExportImage & { bytes: number })[] = [];
  for (const item of items.filter(i => withImages.has(i.id))) {
    limit?.throwIfAborted();
    const kind = kindOf(item);
    const images: MediaRow[] = await visibleAttachments(client, user, kind, item.id, now);
    images.forEach((image, n) => {
      const extension = image.format === 'jpeg' ? 'jpg' : image.format;
      const path = `Imágenes/${item.id}-${n + 1}.${extension}`;
      item.images.set(image.id, path);
      found.push({
        kind,
        noteId: item.id,
        attachmentId: image.id,
        path,
        bytes: Number(image.bytes),
      });
    });
  }
  return found;
}

const readOnly = <T>(db: Pool, fn: (client: PoolClient) => Promise<T>): Promise<T> =>
  withTransaction(async client => {
    await client.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
    await client.query("SET LOCAL statement_timeout='30s'");
    return fn(client);
  }, db);

async function index(client: PoolClient, user: string, limit?: AbortSignal) {
  limit?.throwIfAborted();
  const folders = (
    await client.query<Folder>(
      'SELECT id,name,color FROM note_groups WHERE user_id=$1 ORDER BY position,id',
      [user]
    )
  ).rows;
  limit?.throwIfAborted();
  const own = (await client.query<Row>(OWN, [user])).rows;
  limit?.throwIfAborted();
  const shared = (await client.query<Row>(SHARED, [user])).rows;
  limit?.throwIfAborted();
  const group = (await client.query<GroupRow>(GROUP, [user])).rows;
  limit?.throwIfAborted();
  const members = await client.query<{ groupId: string; id: string; name: string }>(
    `SELECT m.group_id AS "groupId",u.id,u.username AS name
     FROM group_members me JOIN group_members m ON m.group_id=me.group_id
     JOIN users u ON u.id=m.user_id WHERE me.user_id=$1`,
    [user]
  );
  return {
    folders,
    items: place(folders, own, shared, group),
    /** Los nombres de quienes están ahora en cada grupo. */
    members: new Map(members.rows.map(m => [`${m.groupId} ${m.id}`, m.name])),
  };
}

/** Lo que ocupará la copia, para enseñarlo antes de bajarla. */
export const summarize = (db: Pool, user: string, now: Date) =>
  readOnly(db, async client => {
    const { items } = await index(client, user);
    const images = await findImages(client, user, now, items);
    return {
      notes: items.length,
      imageCount: images.length,
      imageBytes: images.reduce((sum, image) => sum + image.bytes, 0),
    };
  });

/**
 * Una sola foto de los datos. Al volver ya no ocupa ninguna conexión ni guarda el texto en memoria.
 * `limit` la corta entre consultas; cada consulta tiene su propio tope en `readOnly`.
 */
export async function collect(
  db: Pool,
  user: string,
  now: Date,
  limit: AbortSignal
): Promise<Snapshot> {
  const text = await Spool.open();
  let json: Spool | undefined;
  try {
    const manifest = (json = await Spool.open());
    return await readOnly(db, async client => {
      const { folders, items, members } = await index(client, user, limit);
      const images = (await findImages(client, user, now, items, limit)).map(
        ({ bytes: _bytes, ...image }) => image
      );
      const byId = new Map(items.map(item => [item.id, item]));
      const folderNames = new Map(folders.map(f => [f.id, f.name]));
      const line = (value: unknown, first: boolean) =>
        manifest.write(`${first ? '\n' : ',\n'}${JSON.stringify(value)}`);

      await manifest.write(
        `{"format":"olympus-scribe","version":1,"exportedAt":${JSON.stringify(now)},\n` +
          `"folders":${JSON.stringify(folders)},\n"notes":[`
      );
      const notes: TextEntry[] = [];
      for (const table of ['notes', 'group_notes'] as const) {
        const rows = items.filter(item => item.table === table);
        for (let at = 0; at < rows.length; at += PAGE) {
          limit.throwIfAborted();
          const page = rows.slice(at, at + PAGE);
          const contents = new Map(
            (
              await client.query<{ id: string; content: string | null }>(
                `SELECT id,content FROM ${table} WHERE id=ANY($1::uuid[])`,
                [page.map(item => item.id)]
              )
            ).rows.map(row => [row.id, row.content ?? ''])
          );
          for (const item of page) {
            const { id, title, color, author, shared, folderIds, pinned, created, updated } = item;
            const properties = { id, title, color, author, shared, pinned, created, updated };
            const content = contents.get(id) ?? '';
            const linked = linkedBody(
              content,
              link => byId.get(link),
              person => members.get(`${item.groupId} ${person}`)
            );
            const { body, rest } = placedImages(linked, item.path, item.images);
            const file = noteFile(
              { ...properties, folders: folderIds?.map(folder => folderNames.get(folder)!) },
              item.path,
              body,
              rest
            );
            await line(
              {
                ...properties,
                folderIds,
                trashed: item.trashed || undefined,
                groupId: item.groupId,
                path: item.path,
                images: [...item.images.values()],
                // Solo hace falta para saber qué imagen es cada marca del texto.
                imageIds: rest.length < item.images.size ? [...item.images.keys()] : undefined,
                // El archivo lleva enlaces e imágenes por ruta: aquí queda el texto como estaba guardado.
                content: body === content ? undefined : content,
              },
              !notes.length
            );
            notes.push({
              path: item.path,
              modified: updated ?? shared ?? now,
              text: await text.write(file),
            });
          }
        }
      }

      await manifest.write('\n],\n"reminders":[');
      const start = text.all().bytes;
      await text.write('# Recordatorios\n');
      let section = '';
      for (let at = 0; ; at += PAGE) {
        limit.throwIfAborted();
        const { rows } = await client.query<ExportReminder & { note?: unknown; userId?: string }>(
          `${REMINDERS_OF_USER}
           ORDER BY COALESCE(r.status_id,1), r.date_time, r.id LIMIT ${PAGE} OFFSET $2`,
          [user, at]
        );
        for (const [n, row] of rows.entries()) {
          const { note: _note, userId: _userId, ...reminder } = row;
          const heading =
            { 2: 'Completados', 3: 'Cancelados' }[reminder.statusId as 2 | 3] ?? 'Pendientes';
          if (heading !== section) {
            section = heading;
            await text.write(`\n## ${heading}\n\n`);
          }
          const link =
            reminder.noteId && byId.has(reminder.noteId)
              ? linkedBody(`[[${reminder.noteId}]]`, id => byId.get(id))
              : undefined;
          await text.write(reminderLines(reminder, link));
          await line(reminder, at + n === 0);
        }
        if (rows.length < PAGE) {
          break;
        }
      }
      const reminders = { start, bytes: text.all().bytes - start };

      await manifest.write('\n],\n"templates":[');
      limit.throwIfAborted();
      const templates: TextEntry[] = [];
      const book = new PathBook();
      for (const template of (
        await client.query<Template>(`${TEMPLATES_OF_USER} ORDER BY position,created_at`, [user])
      ).rows) {
        const { version: _version, ...rest } = template;
        const path = book.take('Plantillas', safeName(template.name, 'Plantilla'), '.md');
        await line({ ...rest, path }, !templates.length);
        const folder = template.folderId === null ? undefined : folderNames.get(template.folderId);
        templates.push({
          path,
          modified: now,
          text: await text.write(templateFile(template, folder)),
        });
      }
      await manifest.write('\n]}\n');
      return {
        notes,
        templates,
        reminders,
        manifest: manifest.all(),
        images,
        text,
        json: manifest,
      };
    });
  } catch (error) {
    await text.close();
    await json?.close();
    throw error;
  }
}
