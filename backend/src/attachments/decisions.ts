import fs from 'fs/promises';
import { constants, existsSync } from 'fs';
import path from 'path';
import { createHash } from 'crypto';
import { ClientBase } from 'pg';
import { z } from 'zod';
import { DiskObject, Inventory, LegacyRef } from './inventory';
const uuid = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const schema = z
  .object({
    version: z.literal(1),
    decisiones: z
      .array(
        z.discriminatedUnion('tipo', [
          z
            .object({
              tipo: z.literal('referencia'),
              id: z
                .string()
                .regex(new RegExp('^(notas|grupos|perfiles):' + uuid + ':(0|[1-9][0-9]{0,8})$')),
              accion: z.literal('cuarentena'),
            })
            .strict(),
          z
            .object({
              tipo: z.literal('objeto'),
              id: z.string().regex(/^[0-9a-f]{64}$/),
              accion: z.literal('cuarentena'),
            })
            .strict(),
        ])
      )
      .max(100000),
  })
  .strict();
export type Decision = z.infer<typeof schema>['decisiones'][number];
export const decisionKey = (d: Decision) => d.tipo + ':' + d.id;
export const referenceDecisionId = (r: LegacyRef) => r.source + ':' + r.target + ':' + r.position;
export function objectDecisionId(
  o: Pick<DiskObject, 'physicalId' | 'paths' | 'bytes' | 'fingerprint' | 'category'>
): string {
  return createHash('sha256')
    .update(JSON.stringify([o.physicalId, [...o.paths].sort(), o.bytes, o.fingerprint, o.category]))
    .digest('hex');
}
export function parseDecisions(value: unknown): Decision[] {
  const result = schema.safeParse(value);
  if (!result.success) {
    throw new Error('decisiones_invalidas');
  }
  const rows = result.data.decisiones;
  if (new Set(rows.map(decisionKey)).size !== rows.length) {
    throw new Error('decisiones_invalidas');
  }
  return rows;
}
export function decisionsArgument(args: string[]): string | undefined {
  if (!args.length) {
    return undefined;
  }
  if (args.length !== 2 || args[0] !== '--decisiones' || !path.isAbsolute(args[1])) {
    throw new Error('decisiones_invalidas');
  }
  return args[1];
}
export async function readDecisions(
  file?: string,
  repositoryRoot = existsSync(path.resolve(__dirname, '../../../docker-compose.yml'))
    ? path.resolve(__dirname, '../../..')
    : path.resolve(__dirname, '../..')
): Promise<Decision[]> {
  if (file === undefined) {
    return [];
  }
  let handle: Awaited<ReturnType<typeof fs.open>> | undefined;
  try {
    const canonical = path.join(await fs.realpath(path.dirname(file)), path.basename(file));
    const relative = path.relative(await fs.realpath(repositoryRoot), canonical);
    if (
      !relative ||
      (!relative.startsWith('..' + path.sep) && relative !== '..' && !path.isAbsolute(relative))
    ) {
      throw new Error();
    }
    handle = await fs.open(
      canonical,
      constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK
    );
    const stat = await handle.stat();
    if (!stat.isFile() || stat.size > 1048576) {
      throw new Error();
    }
    const buffer = Buffer.alloc(1048577);
    let size = 0;
    for (;;) {
      const r = await handle.read(buffer, size, buffer.length - size, size);
      if (!r.bytesRead) {
        break;
      }
      size += r.bytesRead;
      if (size > 1048576) {
        throw new Error();
      }
    }
    return parseDecisions(JSON.parse(buffer.subarray(0, size).toString('utf8')));
  } catch {
    throw new Error('decisiones_invalidas');
  } finally {
    await handle?.close();
  }
}
export async function persistedDecisions(c: ClientBase): Promise<Decision[]> {
  if (!(await c.query("SELECT to_regclass('attachment_quarantine_decisions') t")).rows[0].t) {
    return [];
  }
  const rows = (
    await c.query(
      'SELECT target_kind AS tipo,target_key AS id,action AS accion FROM attachment_quarantine_decisions ORDER BY target_kind,target_key LIMIT 100001'
    )
  ).rows;
  return parseDecisions({ version: 1, decisiones: rows });
}
export const mergeDecisions = (stored: Decision[], supplied: Decision[]): Decision[] => [
  ...new Map([...stored, ...supplied].map(d => [decisionKey(d), d])).values(),
];
export function selectDecisions(i: Inventory, decisions: Decision[]) {
  const objects = new Map(i.objects.map(o => [objectDecisionId(o), o]));
  const refs = new Map(i.refs.map(r => [referenceDecisionId(r), r]));
  const approved = new Set<string>(),
    touched = new Set<string>(),
    references = new Set<string>();
  const targets = new Map<string, string>();
  for (const d of decisions) {
    const physical =
      d.tipo === 'objeto' ? objects.get(d.id)?.physicalId : refs.get(d.id)?.physicalId;
    if (!physical) {
      throw new Error('decisiones_invalidas');
    }
    targets.set(decisionKey(d), physical);
    touched.add(physical);
    if (d.tipo === 'objeto') {
      approved.add(physical);
    } else {
      references.add(d.id);
    }
  }
  for (const o of i.objects) {
    if (o.references.length && o.references.every(r => references.has(referenceDecisionId(r)))) {
      approved.add(o.physicalId);
    }
    if (approved.has(o.physicalId)) {
      for (const r of o.references) {
        references.add(referenceDecisionId(r));
      }
    }
  }
  return { approved, touched, references, targets };
}
export type DecisionSelection = ReturnType<typeof selectDecisions>;
