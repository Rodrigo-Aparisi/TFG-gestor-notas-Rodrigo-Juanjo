import { test, expect, APIRequestContext } from '@playwright/test';
const { syntheticCheck } = require('../cutover-check.cjs') as {
  syntheticCheck: (request: APIRequestContext) => Promise<void>;
};
test.use({ trace: 'off', screenshot: 'off', video: 'off' });
test('B15 comprueba el corte con cuentas nuevas y las elimina por los flujos previstos', async ({
  page,
  request,
}) => {
  const document = await page.goto('/');
  expect(document!.headers()['content-security-policy']).toContain("default-src 'none'");
  await syntheticCheck(request);
  expect((await request.get('/api/health')).status()).toBe(200);
});
