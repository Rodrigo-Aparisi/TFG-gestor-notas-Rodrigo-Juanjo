import fs from 'fs/promises';
import path from 'path';
import os from 'os';
import {
  parseDecisions,
  readDecisions,
  selectDecisions,
  decisionsArgument,
} from '../attachments/decisions';
let root: string;
beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'b10-decisions-'));
});
afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true });
});
const id = 'notas:00000000-0000-4000-8000-000000000001:0';
it('admite solo el contrato cerrado de referencia u objeto y la opción exacta', () => {
  const decisiones = [
    { tipo: 'referencia', id, accion: 'cuarentena' },
    { tipo: 'objeto', id: 'a'.repeat(64), accion: 'cuarentena' },
  ];
  expect(parseDecisions({ version: 1, decisiones })).toEqual(decisiones);
  expect(decisionsArgument([])).toBeUndefined();
  expect(decisionsArgument(['--decisiones', '/operacion/decisiones.json'])).toBe(
    '/operacion/decisiones.json'
  );
  expect(() => decisionsArgument(['--decisiones'])).toThrow('decisiones_invalidas');
});
it('rechaza duplicados, acciones, nombres de disco y claves no previstas', () => {
  const d = { tipo: 'referencia', id, accion: 'cuarentena' };
  for (const value of [
    { version: 1, decisiones: [d, d] },
    { version: 1, decisiones: [{ ...d, accion: 'publicar' }] },
    { version: 1, decisiones: [{ ...d, path: '/uploads/SEÑUELO.png' }] },
    { version: 1, decisiones: [{ tipo: 'objeto', id: 'a.png', accion: 'cuarentena' }] },
  ]) {
    expect(() => parseDecisions(value)).toThrow('decisiones_invalidas');
  }
});
it('lee JSON externo regular y rechaza fichero interior, enlace o JSON inválido', async () => {
  const repo = path.join(root, 'repo');
  await fs.mkdir(repo);
  const file = path.join(root, 'decisiones.json');
  await fs.writeFile(file, JSON.stringify({ version: 1, decisiones: [] }));
  expect(await readDecisions(file, repo)).toEqual([]);
  const inside = path.join(repo, 'decisiones.json');
  await fs.copyFile(file, inside);
  await expect(readDecisions(inside, repo)).rejects.toThrow('decisiones_invalidas');
  const link = path.join(root, 'enlace');
  await fs.symlink(file, link);
  await expect(readDecisions(link, repo)).rejects.toThrow('decisiones_invalidas');
  await fs.writeFile(file, 'SEÑUELO');
  await expect(readDecisions(file, repo)).rejects.toThrow('decisiones_invalidas');
});
it('una decisión de un id no inventariado falla cerrada', () => {
  expect(() =>
    selectDecisions(
      { objects: [], refs: [], totalBytes: 0, freeBytes: 0 },
      parseDecisions({ version: 1, decisiones: [{ tipo: 'referencia', id, accion: 'cuarentena' }] })
    )
  ).toThrow('decisiones_invalidas');
});
