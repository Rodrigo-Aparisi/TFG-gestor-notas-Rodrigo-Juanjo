import { createHmac, timingSafeEqual } from 'crypto';

/** Códigos de un solo uso por tiempo (RFC 6238), como los piden todas las aplicaciones: SHA-1. */
const PERIOD_MS = 30_000;
const DIGITS = 6;
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

/** Base32 sin relleno (RFC 4648). */
export function base32(data: Uint8Array): string {
  let out = '';
  let held = 0;
  let bits = 0;
  for (const byte of data) {
    held = (held << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      out += ALPHABET[(held >>> bits) & 31];
    }
    held &= (1 << bits) - 1;
  }
  return bits > 0 ? out + ALPHABET[(held << (5 - bits)) & 31] : out;
}

export const windowAt = (at: Date): number => Math.floor(at.getTime() / PERIOD_MS);

export function codeFor(secret: Buffer, window: number): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(window));
  const mac = createHmac('sha1', secret).update(counter).digest();
  const offset = mac[mac.length - 1] & 15;
  const value = (mac.readUInt32BE(offset) & 0x7fffffff) % 10 ** DIGITS;
  return String(value).padStart(DIGITS, '0');
}

/**
 * La ventana a la que pertenece el código, con una de margen a cada lado para relojes que no van a
 * la par, o null. Las que no pasan de `spent` ya se gastaron y no valen.
 */
export function matchingWindow(
  secret: Buffer,
  code: string,
  at: Date,
  spent: number | null
): number | null {
  const now = windowAt(at);
  const given = Buffer.from(code);
  let found: number | null = null;
  for (const window of [now - 1, now, now + 1]) {
    const right = Buffer.from(codeFor(secret, window));
    if (
      given.length === right.length &&
      timingSafeEqual(given, right) &&
      (spent === null || window > spent)
    ) {
      found = window;
    }
  }
  return found;
}

/** Lo que lee la aplicación de códigos, por QR o por enlace. */
export function setupUri(secret: string, account: string): string {
  const issuer = encodeURIComponent('Olympus Scribe');
  return `otpauth://totp/${issuer}:${encodeURIComponent(account)}?secret=${secret}&issuer=${issuer}&algorithm=SHA1&digits=${DIGITS}&period=${PERIOD_MS / 1000}`;
}
