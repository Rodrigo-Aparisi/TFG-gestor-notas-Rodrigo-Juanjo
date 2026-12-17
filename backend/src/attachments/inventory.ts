import fs from 'fs/promises';
import { constants } from 'fs';
import path from 'path';
import { createHash } from 'crypto';
import { ClientBase } from 'pg';
import { inspectImage, Inspection } from './imageInspection';
export type Source = 'notas' | 'grupos' | 'perfiles';
export interface LegacyRef {
  source: Source;
  target: string;
  owner: string | null;
  position: number;
  raw: string | null;
}
export const categories = [
  'relativa_admitida',
  'absoluta_admitida',
  'absoluta_no_admitida',
  'esquema_no_http',
  'path_inseguro',
  'formato_no_reconocido',
] as const;
export type ReferenceCategory = (typeof categories)[number];
export function resolveLegacy(
  raw: string | null,
  origins: string[],
  source: Source
): { category: ReferenceCategory; relative?: string } {
  if (raw === null || raw === '') {
    return { category: 'formato_no_reconocido' };
  }
  // eslint-disable-next-line no-control-regex -- Rechaza controles antes de que URL los normalice.
  if (/[\\%\s\x00-\x1f]/.test(raw) || raw.includes('..') || raw.startsWith('//')) {
    return { category: 'path_inseguro' };
  }
  if (source === 'perfiles' && /^profile-[0-9]+-[0-9]+\.(jpg|png|gif|webp)$/.test(raw)) {
    return { category: 'relativa_admitida', relative: 'profile-images/' + raw };
  }
  const relative = raw.startsWith('/');
  let url: URL;
  try {
    url = new URL(raw, relative ? 'https://relative.invalid' : undefined);
  } catch {
    return { category: 'formato_no_reconocido' };
  }
  if (!['http:', 'https:'].includes(url.protocol)) {
    return { category: 'esquema_no_http' };
  }
  if (url.username || url.password || url.search || url.hash) {
    return { category: 'path_inseguro' };
  }
  if (!relative && !origins.includes(url.origin)) {
    return { category: 'absoluta_no_admitida' };
  }
  const m =
    /^\/(?:uploads\/)?(note-images|group-note-images|profile-images)\/([A-Za-z0-9_-][A-Za-z0-9_.-]*\.(?:jpg|png|gif|webp))$/.exec(
      url.pathname
    );
  if (!m || (!url.pathname.startsWith('/uploads/') && m[1] !== 'note-images')) {
    return { category: 'formato_no_reconocido' };
  }
  return {
    category: relative ? 'relativa_admitida' : 'absoluta_admitida',
    relative: m[1] + '/' + m[2],
  };
}
function parts(relative: string): string[] {
  if (path.isAbsolute(relative) || relative.includes('\\') || relative.includes('\0')) {
    throw new Error('path_inseguro');
  }
  const p = relative.split('/');
  if (p.some(x => !x || x === '.' || x === '..')) {
    throw new Error('path_inseguro');
  }
  return p;
}
async function directory(root: string) {
  if (!path.isAbsolute(root)) {
    throw new Error('raiz_invalida');
  }
  let handle = await fs.open('/', constants.O_RDONLY | constants.O_DIRECTORY);
  try {
    for (const part of parts(root.slice(1))) {
      const next = await fs.open(
        '/proc/self/fd/' + handle.fd + '/' + part,
        constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW
      );
      await handle.close();
      handle = next;
    }
    return handle;
  } catch (error) {
    await handle.close();
    throw error;
  }
}
async function openRelative(root: string, relative: string) {
  const p = parts(relative);
  let dir = await directory(root);
  try {
    for (const part of p.slice(0, -1)) {
      const next = await fs.open(
        '/proc/self/fd/' + dir.fd + '/' + part,
        constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW
      );
      await dir.close();
      dir = next;
    }
    return await fs.open(
      '/proc/self/fd/' + dir.fd + '/' + p[p.length - 1],
      constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK
    );
  } finally {
    await dir.close();
  }
}
export async function readRegular(
  root: string,
  relative: string,
  guard: () => void = () => {}
): Promise<{
  buffer: Buffer;
  fingerprint: string;
  bytes: number;
  physicalId: string;
  changed: boolean;
}> {
  guard();
  const h = await openRelative(root, relative);
  try {
    const before = await h.stat({ bigint: true });
    if (!before.isFile()) {
      throw new Error('no_regular');
    }
    if (before.size > 26214400n) {
      throw new Error('limite_recursos');
    }
    const bounded = Buffer.alloc(26214401);
    let used = 0;
    while (used < bounded.length) {
      guard();
      const read = await h.read(bounded, used, bounded.length - used, used);
      if (!read.bytesRead) {
        break;
      }
      used += read.bytesRead;
    }
    if (used > 26214400) {
      throw new Error('limite_recursos');
    }
    const buffer = Buffer.from(bounded.subarray(0, used));
    const after = await h.stat({ bigint: true });
    guard();
    const fingerprint = createHash('sha256').update(buffer).digest('hex');
    guard();

    return {
      buffer,
      fingerprint,
      bytes: buffer.length,
      physicalId: before.dev + ':' + before.ino,
      changed:
        before.size !== after.size ||
        before.mtimeNs !== after.mtimeNs ||
        before.ctimeNs !== after.ctimeNs,
    };
  } finally {
    await h.close();
  }
}
export interface ResolvedRef extends LegacyRef {
  category: ReferenceCategory;
  relative?: string;
  physicalId: string;
  resolution: 'present' | 'missing' | 'unreadable' | 'symlink_escape' | 'unsafe';
}
export interface DiskObject {
  physicalId: string;
  paths: string[];
  bytes: number;
  fingerprint: string | null;
  category: 'regular' | 'symlink' | 'nonregular' | 'unreadable' | 'missing' | 'unsafe';
  inspection: Inspection | null;
  references: ResolvedRef[];
  ambiguous: boolean;
  changed: boolean;
}
export interface Inventory {
  objects: DiskObject[];
  refs: ResolvedRef[];
  totalBytes: number;
  freeBytes: number;
}
export async function scanInventory(
  root: string,
  refs: LegacyRef[],
  origins: string[],
  stopped: () => boolean = () => false,
  managed: ReadonlySet<string> = new Set()
): Promise<Inventory> {
  const objects = new Map<string, DiskObject>();
  const byPath = new Map<string, DiskObject>();
  const rootHandle = await directory(root);
  let entries = 0;
  const add = (id: string, relative: string, bytes: number, category: DiskObject['category']) => {
    let o = objects.get(id);
    if (!o) {
      o = {
        physicalId: id,
        paths: [],
        bytes,
        fingerprint: null,
        category,
        inspection: null,
        references: [],
        ambiguous: false,
        changed: false,
      };
      objects.set(id, o);
    }
    o.paths.push(relative);
    byPath.set(relative, o);
    return o;
  };
  const walk = async (fd: number, prefix: string): Promise<void> => {
    const names = await fs.readdir('/proc/self/fd/' + fd);
    for (const name of names.sort()) {
      if (stopped() || ++entries > 100000) {
        throw new Error('limite_recursos');
      }
      const relative = prefix + name,
        anchored = '/proc/self/fd/' + fd + '/' + name;
      if (managed.has(relative)) {
        continue;
      }
      let stat;
      try {
        stat = await fs.lstat(anchored, { bigint: true });
      } catch {
        add('unreadable:' + relative, relative, 0, 'unreadable');
        continue;
      }
      if (stat.isSymbolicLink()) {
        add('symlink:' + relative, relative, Number(stat.size), 'symlink');
        continue;
      }
      if (stat.isDirectory()) {
        let child;
        try {
          child = await fs.open(
            anchored,
            constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW
          );
          await walk(child.fd, relative + '/');
        } finally {
          await child?.close();
        }
        continue;
      }
      if (!stat.isFile()) {
        add('nonregular:' + relative, relative, 0, 'nonregular');
        continue;
      }
      const id = stat.dev + ':' + stat.ino,
        known = objects.has(id);
      const o = add(id, relative, Number(stat.size), 'regular');
      if (known) {
        continue;
      }
      if (o.bytes > 26214400) {
        o.inspection = {
          category: 'limite_recursos',
          inputBytes: o.bytes,
          outputBytes: 0,
          width: 0,
          height: 0,
          metadata: false,
          outputMetadata: false,
          outputFormat: '',
          transparent: false,
          overInput: true,
          overPixels: false,
          overDimension: false,
          overOutput: false,
        };
        continue;
      }
      try {
        const read = await readRegular(root, relative);
        o.fingerprint = read.fingerprint;
        o.changed = read.changed || read.physicalId !== id || read.bytes !== o.bytes;
        o.inspection = await inspectImage(read.buffer);
      } catch {
        o.category = 'unreadable';
      }
    }
  };
  let stat;
  try {
    await walk(rootHandle.fd, '');
    stat = await fs.statfs('/proc/self/fd/' + rootHandle.fd, { bigint: true });
  } finally {
    await rootHandle.close();
  }
  const resolved: ResolvedRef[] = refs.map(r => {
    const parsed = resolveLegacy(r.raw, origins, r.source);
    let object = parsed.relative ? byPath.get(parsed.relative) : undefined;
    if (!object && parsed.relative) {
      object = [...objects.values()].find(
        o => o.category === 'symlink' && o.paths.some(p => parsed.relative!.startsWith(p + '/'))
      );
    }
    if (!object) {
      const id =
        (parsed.relative ? 'missing:' : 'unsafe:') +
        (parsed.relative || r.source + ':' + r.target + ':' + r.position);
      object =
        objects.get(id) ||
        add(id, parsed.relative || '', 0, parsed.relative ? 'missing' : 'unsafe');
    }
    const expected =
      r.source === 'notas'
        ? 'note-images/'
        : r.source === 'grupos'
          ? 'group-note-images/'
          : 'profile-images/';
    const wrongRoot = Boolean(parsed.relative && !parsed.relative.startsWith(expected));
    const resolution: ResolvedRef['resolution'] = wrongRoot
      ? 'unsafe'
      : object.category === 'regular'
        ? 'present'
        : object.category === 'symlink'
          ? 'symlink_escape'
          : object.category === 'missing'
            ? 'missing'
            : object.category === 'unreadable'
              ? 'unreadable'
              : 'unsafe';
    const result = { ...r, ...parsed, physicalId: object.physicalId, resolution };
    object.references.push(result);
    return result;
  });
  for (const o of objects.values()) {
    const scopes = new Set(o.references.map(r => (r.source === 'grupos' ? 'g:' : 'u:') + r.owner));
    o.ambiguous = scopes.size > 1 || o.references.some(r => !r.owner || r.resolution !== 'present');
  }
  return {
    objects: [...objects.values()],
    refs: resolved,
    totalBytes: Number(stat.blocks * stat.bsize),
    freeBytes: Number(stat.bavail * stat.bsize),
  };
}
export async function readLegacyRefs(client: ClientBase): Promise<LegacyRef[]> {
  await client.query(`DECLARE b10_refs NO SCROLL CURSOR FOR
    SELECT 'notas' AS source,n.id::text AS target,n.user_id::text AS owner,(x.ord-1)::int AS position,x.raw
    FROM notes n CROSS JOIN LATERAL unnest(n.images) WITH ORDINALITY AS x(raw,ord)
    UNION ALL SELECT 'grupos',n.id::text,n.group_id::text,(x.ord-1)::int,x.raw
    FROM group_notes n CROSS JOIN LATERAL unnest(n.images) WITH ORDINALITY AS x(raw,ord)
    UNION ALL SELECT 'perfiles',id::text,id::text,0,profile_image FROM users WHERE profile_image IS NOT NULL`);
  const refs: LegacyRef[] = [];
  try {
    for (;;) {
      const { rows } = await client.query('FETCH FORWARD 500 FROM b10_refs');
      if (!rows.length) {
        break;
      }
      refs.push(...rows);
      if (refs.length > 100000 || rows.some(r => r.raw !== null && r.raw.length > 500)) {
        throw new Error('limite_recursos');
      }
    }
  } finally {
    await client.query('CLOSE b10_refs');
  }
  return refs;
}

export async function managedStoragePaths(c: ClientBase): Promise<Set<string>> {
  const paths = new Set<string>();
  if (!(await c.query("SELECT to_regclass('attachments') t")).rows[0].t) {
    return paths;
  }
  for (const a of (await c.query("SELECT object_key FROM attachments WHERE state<>'deleted'"))
    .rows) {
    paths.add('objects/' + a.object_key);
  }
  if ((await c.query("SELECT to_regclass('attachment_reservations') t")).rows[0].t) {
    for (const a of (
      await c.query(
        `SELECT a.object_key FROM attachments a JOIN attachment_reservations r ON r.attachment_id=a.id WHERE r.state IN ('held','reclaiming')`
      )
    ).rows) {
      paths.add('tmp/' + a.object_key + '.input');
      paths.add('tmp/' + a.object_key + '.output');
    }
  }
  return paths;
}
