import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { scanInventory, resolveLegacy, readRegular, LegacyRef } from '../attachments/inventory';
import { synthetic } from './helpers/syntheticImages';
let parent: string, root: string;
const ref = (
  raw: string,
  owner = 'cuenta-a',
  source: LegacyRef['source'] = 'notas',
  position = 0
): LegacyRef => ({ source, target: 'nota-a', owner, position, raw });
beforeEach(async () => {
  parent = await fs.mkdtemp(path.join(os.tmpdir(), 'b10-'));
  root = path.join(parent, 'volume');
  await fs.mkdir(root);
  await fs.mkdir(path.join(root, 'note-images'));
});
afterEach(async () => {
  await fs.rm(parent, { recursive: true, force: true });
});
it.each([
  '../outside.png',
  '/etc/passwd',
  '/uploads/note-images/../outside.png',
  '/uploads/note-images/%2e%2e/a.png',
])('rechaza %s sin salir del volumen', async raw => {
  await fs.writeFile(path.join(parent, 'outside.png'), 'señuelo');
  const r = resolveLegacy(raw, [], 'notas');
  expect(r.relative).toBeUndefined();
  await expect(readRegular(root, raw)).rejects.toThrow();
});
it('rechaza symlinks de archivo y de directorio', async () => {
  await fs.writeFile(path.join(parent, 'outside.png'), await synthetic('png'));
  await fs.symlink(path.join(parent, 'outside.png'), path.join(root, 'note-images', 'a.png'));
  await fs.symlink(parent, path.join(root, 'alias'));
  const i = await scanInventory(root, [ref('/uploads/note-images/a.png')], []);
  expect(i.objects.filter(o => o.category === 'symlink')).toHaveLength(2);
  expect(i.refs[0].resolution).toBe('symlink_escape');
  await expect(readRegular(root, 'alias/outside.png')).rejects.toThrow();
});
it('mapea alias y origen exacto sin DNS y conserva posición', async () => {
  await fs.writeFile(path.join(root, 'note-images', 'a.png'), await synthetic('png'));
  const i = await scanInventory(
    root,
    [
      ref('/note-images/a.png'),
      ref('https://local.invalid/uploads/note-images/a.png', 'cuenta-a', 'notas', 1),
    ],
    ['https://local.invalid']
  );
  expect(i.objects).toHaveLength(1);
  expect(i.refs.map(r => r.position)).toEqual([0, 1]);
  expect(i.refs.every(r => r.resolution === 'present')).toBe(true);
  expect(
    resolveLegacy(
      'https://local.invalid.evil/uploads/note-images/a.png',
      ['https://local.invalid'],
      'notas'
    ).category
  ).toBe('absoluta_no_admitida');
});
it('un hardlink cuenta una vez y una copia igual conserva dos consumos físicos', async () => {
  const a = path.join(root, 'note-images', 'a.png');
  await fs.writeFile(a, await synthetic('png'));
  await fs.link(a, path.join(root, 'note-images', 'b.png'));
  await fs.copyFile(a, path.join(root, 'note-images', 'c.png'));
  const i = await scanInventory(root, [], []);
  expect(i.objects).toHaveLength(2);
  expect(i.objects.map(o => o.paths.length).sort()).toEqual([1, 2]);
  expect(new Set(i.objects.map(o => o.fingerprint)).size).toBe(1);
});
it('huérfano y ausente quedan identificados sin inventar propietario', async () => {
  await fs.writeFile(path.join(root, 'note-images', 'a.png'), await synthetic('png'));
  const i = await scanInventory(root, [ref('/note-images/ausente.png')], []);
  expect(i.objects.some(o => o.category === 'missing')).toBe(true);
  expect(i.objects.find(o => o.category === 'regular')?.references).toEqual([]);
});
it('mismo archivo entre cuentas o ámbitos no concede lectura', async () => {
  await fs.writeFile(path.join(root, 'note-images', 'a.png'), await synthetic('png'));
  const i = await scanInventory(
    root,
    [
      ref('/note-images/a.png'),
      { ...ref('/note-images/a.png', 'cuenta-b'), target: 'nota-b' },
      ref('/note-images/a.png', 'grupo-a', 'grupos', 2),
    ],
    []
  );
  expect(i.objects[0].ambiguous).toBe(true);
});
it('detecta modificación por huella entre inventarios', async () => {
  const p = path.join(root, 'note-images', 'a.png');
  await fs.writeFile(p, await synthetic('png'));
  const a = await scanInventory(root, [], []);
  await fs.writeFile(p, await synthetic('jpeg'));
  const b = await scanInventory(root, [], []);
  expect(a.objects[0].fingerprint).not.toBe(b.objects[0].fingerprint);
});
it('perfil aislado exige nombre del writer y null no se normaliza a una ruta', () => {
  expect(resolveLegacy('profile-123-456.png', [], 'perfiles').relative).toBe(
    'profile-images/profile-123-456.png'
  );
  expect(resolveLegacy(null, [], 'perfiles').relative).toBeUndefined();
  expect(resolveLegacy('a.png', [], 'perfiles').relative).toBeUndefined();
});
