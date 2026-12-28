import { codeFor, windowAt } from '../../secondStep/totp';

/** Clave solo para pruebas. */
export const TEST_KEY = 'ab'.repeat(32);

/** La aplicación de códigos del móvil: recibe el secreto en base32, como lo lee del QR. */
export function appCode(secret: string, at: Date, shift = 0): string {
  const bits = [...secret]
    .map(ch => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(ch).toString(2).padStart(5, '0'))
    .join('');
  const bytes = bits.match(/.{8}/g) ?? [];
  return codeFor(Buffer.from(bytes.map(b => parseInt(b, 2))), windowAt(at) + shift);
}

/** Un código de seis cifras que no vale en ninguna ventana cercana. */
export function wrongCode(secret: string, at: Date): string {
  const near = [-2, -1, 0, 1, 2].map(shift => appCode(secret, at, shift));
  return ['111111', '222222', '333333', '444444', '555555', '666666'].find(
    code => !near.includes(code)
  )!;
}
