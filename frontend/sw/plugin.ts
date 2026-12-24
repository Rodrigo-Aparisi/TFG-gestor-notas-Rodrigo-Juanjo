import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Plugin } from 'vite';

/** Lo que se guarda además de lo que genera Vite. */
const PUBLIC = [
  'manifest.json',
  'sandalias_aladas.svg',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/apple-touch-icon.png',
  'icons/badge-96.png',
];

/** `sw.js` para estos ficheros: su versión cambia si cambia cualquiera de ellos o el propio programa. */
export function serviceWorker(worker: string, files: Map<string, string | Uint8Array>): string {
  const hash = createHash('sha256').update(worker);
  const paths = Array.from(files.keys()).sort();
  for (const path of paths) hash.update(`\0${path}\0`).update(files.get(path)!);
  const version = hash.digest('hex').slice(0, 16);
  return `const VERSION = '${version}';\nconst FILES = ${JSON.stringify(paths)};\n${worker}`;
}

/** Escribe `/sw.js` al terminar de construir la web. */
export function offlineApp(): Plugin {
  let root = '';
  return {
    name: 'olympus-offline-app',
    apply: 'build',
    configResolved(config) {
      root = config.root;
    },
    writeBundle(options, bundle) {
      const files = new Map<string, string | Uint8Array>();
      for (const [name, file] of Object.entries(bundle)) {
        // Todo navegador con service worker entiende woff2.
        if (/\.(map|woff)$/.test(name)) continue;
        files.set(`/${name}`, file.type === 'chunk' ? file.code : file.source);
      }
      for (const name of PUBLIC) files.set(`/${name}`, readFileSync(join(root, 'public', name)));
      if (!files.has('/index.html')) this.error('La web no tiene index.html');
      const worker = ['sw/worker.js', 'sw/push.js']
        .map(name => readFileSync(join(root, name), 'utf8'))
        .join('\n');
      writeFileSync(join(options.dir!, 'sw.js'), serviceWorker(worker, files));
    },
  };
}
