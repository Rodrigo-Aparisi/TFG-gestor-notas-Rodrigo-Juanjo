/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { offlineApp } from './sw/plugin';

export default defineConfig({
  plugins: [react(), offlineApp()],
  server: { port: 3000, strictPort: true },
  build: { outDir: 'dist' },
  test: {
    globals: true,
    environment: 'jsdom',
    // Para que el día que ven las pruebas no dependa del ordenador.
    env: { TZ: 'Europe/Madrid' },
    setupFiles: ['src/setupTests.ts'],
    mockReset: true,
    include: ['{src,obsidian,sw}/**/*.{test,spec}.{ts,tsx}'],
    coverage: { provider: 'v8', reportsDirectory: 'coverage' },
  },
});
