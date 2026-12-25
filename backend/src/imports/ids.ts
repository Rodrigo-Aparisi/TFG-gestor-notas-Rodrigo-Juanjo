import { createHash } from 'crypto';

/** Fijo para siempre: si cambia, repetir una importación duplicaría las notas. */
const NAMESPACE = Buffer.from('6d1f0a5e4c3b4f0e9a7c2b8d5e6f7a10', 'hex');

/** UUID v5 (RFC 9562): los mismos datos dan siempre el mismo id. */
export function stableId(...parts: (string | number)[]): string {
  const hash = createHash('sha1').update(NAMESPACE).update(JSON.stringify(parts)).digest();
  hash[6] = (hash[6] & 0x0f) | 0x50;
  hash[8] = (hash[8] & 0x3f) | 0x80;
  const hex = hash.toString('hex', 0, 16);
  return hex.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');
}
