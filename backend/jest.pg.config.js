/**
 * Tests contra Postgres real (`npm run test:pg`): los de `src/__tests__/pg/`. Usan el servidor
 * de las variables DB_* (con permiso CREATEDB) y una base propia por fichero
 * (`src/__tests__/helpers/testDb.ts`). `npm run test:ci` los deja fuera y no necesita base.
 */
const base = require('./jest.config');

module.exports = {
  ...base,
  testMatch: ['<rootDir>/src/__tests__/pg/**/*.test.ts'],
  testPathIgnorePatterns: ['/node_modules/'],
  testTimeout: 30000,
};
