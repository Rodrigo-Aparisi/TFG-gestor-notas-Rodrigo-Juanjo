import { defineConfig, devices } from '@playwright/test';

// Pruebas en navegador contra el Caddy de prueba de la pila olympus-e2e (scripts/e2e.sh).
export default defineConfig({
  workers: 1,
  testDir: './tests',
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  // scripts/e2e.sh da a cada ejecución su subcarpeta: el informe HTML vacía la suya al generarse
  reporter: [
    ['list'],
    ['html', { outputFolder: process.env.E2E_REPORT_DIR || 'playwright-report', open: 'never' }],
  ],
  use: {
    baseURL: process.env.E2E_BASE_URL || 'https://localhost:18443',
    // CA interna del Caddy de prueba
    ignoreHTTPSErrors: true,
    // La hora que se muestra se compara con la de la VM (TZ de .env.ci)
    timezoneId: 'Europe/Madrid',
    locale: 'es-ES',
    trace: 'retain-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      testIgnore: 'tras-recrear.spec.ts',
      use: { ...devices['Desktop Chrome'] },
    },
    {
      // scripts/e2e.sh lo corre después de recrear backend y frontend
      name: 'tras-recrear',
      testMatch: 'tras-recrear.spec.ts',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
});
