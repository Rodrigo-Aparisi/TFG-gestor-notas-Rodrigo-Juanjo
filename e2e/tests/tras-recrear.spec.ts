import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';

// Corre (proyecto tras-recrear) después de que scripts/e2e.sh recree backend y frontend
test('la imagen subida antes de recrear sigue sirviéndose igual', async ({ request }) => {
  const before = JSON.parse(
    readFileSync(path.join(__dirname, '..', 'estado', 'antes.json'), 'utf8')
  ) as { url: string; size: number };
  const served = await request.get(before.url);
  expect(served.status()).toBe(200);
  expect((await served.body()).length).toBe(before.size);
});
