import { base32, codeFor, matchingWindow, setupUri, windowAt } from '../secondStep/totp';

// RFC 6238, apéndice B, SHA-1. La norma da ocho cifras; aquí se usan las seis últimas.
const SECRET = Buffer.from('12345678901234567890');
const at = (seconds: number) => new Date(seconds * 1000);

it.each([
  [59, '287082'],
  [1111111109, '081804'],
  [1111111111, '050471'],
  [1234567890, '005924'],
  [2000000000, '279037'],
  [20000000000, '353130'],
])('da el código de la norma en el segundo %s', (seconds, code) => {
  expect(codeFor(SECRET, windowAt(at(seconds)))).toBe(code);
});

it('acepta una ventana de margen a cada lado y nunca una ya gastada', () => {
  const now = at(1234567890);
  const w = windowAt(now);
  for (const near of [-1, 0, 1]) {
    expect(matchingWindow(SECRET, codeFor(SECRET, w + near), now, null)).toBe(w + near);
  }
  expect(matchingWindow(SECRET, codeFor(SECRET, w - 2), now, null)).toBeNull();
  expect(matchingWindow(SECRET, codeFor(SECRET, w + 2), now, null)).toBeNull();
  expect(matchingWindow(SECRET, codeFor(SECRET, w), now, w)).toBeNull();
  expect(matchingWindow(SECRET, codeFor(SECRET, w - 1), now, w)).toBeNull();
  expect(matchingWindow(SECRET, codeFor(SECRET, w + 1), now, w)).toBe(w + 1);
});

it('el enlace lleva el secreto en base32 y la cuenta escapada', () => {
  expect(base32(SECRET)).toBe('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
  const uri = new URL(setupUri(base32(SECRET), 'ana+x@example.test'));
  expect(uri.protocol + uri.host).toBe('otpauth:totp');
  expect(decodeURIComponent(uri.pathname)).toContain('ana+x@example.test');
  expect(uri.searchParams.get('secret')).toBe(base32(SECRET));
});
