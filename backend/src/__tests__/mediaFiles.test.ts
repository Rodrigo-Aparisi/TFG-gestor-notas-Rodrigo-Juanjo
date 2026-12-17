import fs from 'fs/promises';
import path from 'path';
import os from 'os';
import { openCanonical } from '../media/files';
let root: string, sandbox: string;
const key = '11111111-1111-4111-8111-111111111111';
beforeEach(async () => {
  sandbox = await fs.mkdtemp(path.join(os.tmpdir(), 'b11-file-'));
  root = path.join(sandbox, 'uploads');
  await fs.mkdir(path.join(root, 'objects'), { recursive: true });
});
afterEach(() => fs.rm(sandbox, { recursive: true, force: true }));
it.each(['../outside', '/etc/passwd', 'objects/' + key, key + '/a', '%2e%2e'])(
  'rechaza clave %s',
  async value => {
    await expect(openCanonical(root, value)).rejects.toThrow();
  }
);
it('abre solo un archivo regular por clave', async () => {
  await fs.writeFile(path.join(root, 'objects', key), 'synthetic');
  const handle = await openCanonical(root, key);
  try {
    expect((await handle.readFile()).toString()).toBe('synthetic');
  } finally {
    await handle.close();
  }
});
it('no sigue symlink de objeto hacia fuera', async () => {
  await fs.writeFile(path.join(sandbox, 'outside'), 'private');
  await fs.symlink(path.join(sandbox, 'outside'), path.join(root, 'objects', key));
  await expect(openCanonical(root, key)).rejects.toThrow();
});
it('no sigue symlink del directorio objects', async () => {
  await fs.mkdir(path.join(sandbox, 'external'));
  await fs.writeFile(path.join(sandbox, 'external', key), 'private');
  await fs.rmdir(path.join(root, 'objects'));
  await fs.symlink(path.join(sandbox, 'external'), path.join(root, 'objects'));
  await expect(openCanonical(root, key)).rejects.toThrow();
});
it('rechaza directorios y hardlinks', async () => {
  await fs.mkdir(path.join(root, 'objects', key));
  await expect(openCanonical(root, key)).rejects.toThrow();
  await fs.rmdir(path.join(root, 'objects', key));
  await fs.writeFile(path.join(sandbox, 'outside'), 'private');
  await fs.link(path.join(sandbox, 'outside'), path.join(root, 'objects', key));
  await expect(openCanonical(root, key)).rejects.toThrow();
});
it('rechaza raíz enlazada y archivo ausente', async () => {
  await expect(openCanonical(root, key)).rejects.toThrow();
  await fs.writeFile(path.join(root, 'objects', key), 'synthetic');
  const handle = await openCanonical(root, key);
  try {
    expect((await handle.readFile()).toString()).toBe('synthetic');
  } finally {
    await handle.close();
  }
  const alias = path.join(sandbox, 'alias');
  await fs.symlink(root, alias);
  await expect(openCanonical(alias, key)).rejects.toThrow();
});
