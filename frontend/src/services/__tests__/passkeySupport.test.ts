import { browserSupportsWebAuthn } from '@simplewebauthn/browser';
import type { Mock } from 'vitest';

vi.mock('@simplewebauthn/browser', () => ({
  browserSupportsWebAuthn: vi.fn(),
  WebAuthnAbortService: { cancelCeremony: vi.fn() },
}));

const supports = browserSupportsWebAuthn as Mock;
const load = () => import('../passkeySupport');

beforeEach(() => {
  vi.resetModules();
  vi.restoreAllMocks();
  supports.mockReturnValue(true);
});
afterEach(() => vi.unstubAllGlobals());

it('pregunta una sola vez si el servidor las tiene', async () => {
  const fetched = vi.fn().mockResolvedValue({ status: 204 });
  vi.stubGlobal('fetch', fetched);
  const { passkeysOn } = await load();
  expect(await Promise.all([passkeysOn(), passkeysOn()])).toEqual([true, true]);
  expect(fetched).toHaveBeenCalledOnce();
});

it('sin dominio en el servidor están apagadas', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ status: 404 }));
  expect(await (await load()).passkeysOn()).toBe(false);
});

it('sin conexión no las ofrece, y vuelve a preguntar la próxima vez', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockRejectedValueOnce(new TypeError('red')).mockResolvedValue({ status: 204 })
  );
  const { passkeysOn } = await load();
  expect(await passkeysOn()).toBe(false);
  expect(await passkeysOn()).toBe(true);
});

it('no se usan sin WebAuthn ni en la app del iPhone', async () => {
  const { canUsePasskeys } = await load();
  const { installApp: app } = await import('../installApp');
  expect(canUsePasskeys()).toBe(true);
  vi.spyOn(app, 'way').mockReturnValue('apple');
  expect(canUsePasskeys()).toBe(true);
  vi.spyOn(app, 'installed').mockReturnValue(true);
  expect(canUsePasskeys()).toBe(false);
  vi.spyOn(app, 'way').mockReturnValue('menu');
  expect(canUsePasskeys()).toBe(true);
  supports.mockReturnValue(false);
  expect(canUsePasskeys()).toBe(false);
});
