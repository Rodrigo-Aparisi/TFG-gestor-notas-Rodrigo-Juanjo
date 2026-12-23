import { defineConfig } from 'vite';

/** El programa que sincroniza con Obsidian: un solo archivo para Node, que se descarga de la web. */
export default defineConfig({
  publicDir: false,
  build: {
    outDir: 'dist',
    emptyOutDir: false,
    ssr: 'obsidian/cli.ts',
    target: 'node22',
    rollupOptions: { output: { entryFileNames: 'olympus-obsidian.mjs', format: 'es' } },
  },
});
