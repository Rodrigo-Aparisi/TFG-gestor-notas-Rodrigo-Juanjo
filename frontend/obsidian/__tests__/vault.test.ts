import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Vault } from '../vault';

/** Lo que otro programa hace justo después de que se abra el archivo. */
const hook = vi.hoisted(() => ({ afterOpen: async () => {} }));
vi.mock('node:fs/promises', async original => {
  const real = await original<typeof import('node:fs/promises')>();
  return {
    ...real,
    open: async (...args: Parameters<typeof real.open>) => {
      const handle = await real.open(...args);
      await hook.afterOpen();
      return handle;
    },
  };
});

let base: string;
beforeEach(async () => {
  base = await fs.mkdtemp(path.join(os.tmpdir(), 'olympus-boveda-'));
});
afterEach(async () => {
  hook.afterOpen = async () => {};
  await fs.rm(base, { recursive: true, force: true });
});

it('una carpeta que es un enlace solo mientras se abre la imagen no saca nada de fuera', async () => {
  const at = (...parts: string[]) => path.join(base, ...parts);
  const png = Buffer.from('\x89PNG\r\n\x1a\nprivada', 'latin1');
  await fs.mkdir(at('fuera'));
  await fs.mkdir(at('boveda', 'Fotos'), { recursive: true });
  await fs.writeFile(at('fuera', 'foto.png'), png);
  // El mismo archivo también está dentro: mirar solo cuál es no basta.
  await fs.link(at('fuera', 'foto.png'), at('boveda', 'Fotos', 'foto.png'));
  const vault = new Vault(at('boveda'));
  expect(await vault.readPicture('Fotos/foto.png')).toHaveProperty('bytes');

  await fs.rename(at('boveda', 'Fotos'), at('boveda', 'aparte'));
  await fs.symlink(at('fuera'), at('boveda', 'Fotos'));
  hook.afterOpen = async () => {
    await fs.unlink(at('boveda', 'Fotos'));
    await fs.rename(at('boveda', 'aparte'), at('boveda', 'Fotos'));
  };
  vi.spyOn(vault as unknown as { inside: () => Promise<string> }, 'inside').mockResolvedValue(
    at('boveda', 'Fotos', 'foto.png')
  );
  expect(await vault.readPicture('Fotos/foto.png')).toEqual({ why: 'está fuera de la bóveda' });
});
