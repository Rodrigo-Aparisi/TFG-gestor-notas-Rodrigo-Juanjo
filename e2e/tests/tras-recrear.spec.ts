import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { apiToken } from '../helpers/users';
import { mediaFixture } from '../helpers/media';
test('la imagen subida antes de recrear sigue sirviéndose igual', async ({ request }) => {
  const before = JSON.parse(readFileSync(path.join(__dirname, '../estado/antes.json'), 'utf8')) as {
    fixture: string;
    url: string;
    size: number;
  };
  expect((await request.get(before.url)).status()).toBe(401);
  await apiToken(request, mediaFixture(before.fixture).owner);
  const served = await request.get(before.url);
  expect(served.status()).toBe(200);
  expect((await served.body()).length).toBe(before.size);
});
