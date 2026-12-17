import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { randomUUID } from 'crypto';
import { storage } from '../attachments/storage';
let root: string, outside: string;
beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'b12-disk-'));
  outside = await fs.mkdtemp(path.join(os.tmpdir(), 'b12-out-'));
});
afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true });
  await fs.rm(outside, { recursive: true, force: true });
});
it.each(['../escape', '/tmp/escape', 'a/b', '%2e%2e'])('rechaza clave %s', async key => {
  await expect(storage(root, key, async s => s.write('input', Buffer.from('x')))).rejects.toThrow(
    'ATTACHMENT_STORAGE'
  );
  expect(await fs.readdir(outside)).toEqual([]);
});
it('publica atómicamente y limpia dos veces', async () => {
  const key = randomUUID();
  await storage(root, key, async s => {
    await s.write('input', Buffer.from('original'));
    await s.write('output', Buffer.from('canonico'));
    await s.publish();
    expect(await s.read('final')).toEqual(Buffer.from('canonico'));
    await s.remove('input');
    await s.remove('input');
    await s.remove('final');
    await s.remove('final');
  });
});
it('no sigue un directorio tmp simbólico', async () => {
  await fs.symlink(outside, path.join(root, 'tmp'));
  await expect(
    storage(root, randomUUID(), s => s.write('input', Buffer.from('x')))
  ).rejects.toThrow('ATTACHMENT_STORAGE');
  expect(await fs.readdir(outside)).toEqual([]);
});
it('no escribe ni borra un archivo simbólico', async () => {
  const key = randomUUID();
  await fs.mkdir(path.join(root, 'tmp'));
  await fs.writeFile(path.join(outside, 'keep'), 'x');
  await fs.symlink(path.join(outside, 'keep'), path.join(root, 'tmp', key + '.input'));
  await expect(storage(root, key, s => s.write('input', Buffer.from('y')))).rejects.toThrow(
    'ATTACHMENT_STORAGE'
  );
  await expect(storage(root, key, s => s.remove('input'))).rejects.toThrow('ATTACHMENT_STORAGE');
  expect(await fs.readFile(path.join(outside, 'keep'), 'utf8')).toBe('x');
});
it('no publica sobre un destino existente o simbólico', async () => {
  const key = randomUUID();
  await fs.mkdir(path.join(root, 'objects'));
  await fs.writeFile(path.join(outside, 'keep'), 'x');
  await fs.symlink(path.join(outside, 'keep'), path.join(root, 'objects', key));
  await expect(
    storage(root, key, async s => {
      await s.write('output', Buffer.from('y'));
      await s.publish();
    })
  ).rejects.toThrow('ATTACHMENT_STORAGE');
  expect(await fs.readFile(path.join(outside, 'keep'), 'utf8')).toBe('x');
});
it('rechaza raíz simbólica y enlaces físicos', async () => {
  const alias = path.join(outside, 'alias');
  await fs.symlink(root, alias);
  await expect(storage(alias, randomUUID(), s => s.remove('final'))).rejects.toThrow(
    'ATTACHMENT_STORAGE'
  );
  const key = randomUUID();
  await fs.mkdir(path.join(root, 'objects'));
  await fs.writeFile(path.join(outside, 'keep'), 'x');
  await fs.link(path.join(outside, 'keep'), path.join(root, 'objects', key));
  await expect(storage(root, key, s => s.remove('final'))).rejects.toThrow('ATTACHMENT_STORAGE');
});
it('conserva intactos los errores del callback', async () => {
  const semantic = new Error('formato inválido');
  const sql = Object.assign(new Error('fallo SQL'), { code: '23514' });
  const forged = Object.assign(new Error('callback'), {
    code: 'EACCES',
    errno: -13,
    syscall: 'open',
  });
  for (const error of [semantic, sql, forged]) {
    await expect(
      storage(root, randomUUID(), async () => {
        throw error;
      })
    ).rejects.toBe(error);
  }
});
