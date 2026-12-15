import bcrypt from 'bcrypt';

// Hashes generados con bcrypt 5.1.1 en Node 18, la combinación anterior al incremento 6 del lavado
// (evidencia: 05-impl-a/inc6-plan/bcrypt/hash-bcrypt-5.1.1-node18.txt). Las contraseñas guardadas en
// producción tienen este formato: tras subir bcrypt, quien ya tiene cuenta tiene que poder entrar.
const PASSWORD = 'Contraseña de prueba A6';
const HASH_5_1_1 = '$2b$10$txpdjpRllGArJ9K9OUX29OpzFSBateAMtO1jGjQ6WyRE8ei47YbKa';
const LONG_PASSWORD = 'x'.repeat(80);
const LONG_HASH_5_1_1 = '$2b$10$ETgA2ThvttMA/zKAg2bmHehv9bl.khG/jgpk0eKmVR.P4/owo5vwa';

describe('bcrypt con hashes generados por bcrypt 5.1.1', () => {
  it('acepta la contraseña correcta', async () => {
    await expect(bcrypt.compare(PASSWORD, HASH_5_1_1)).resolves.toBe(true);
  });

  it('rechaza una contraseña distinta', async () => {
    await expect(bcrypt.compare('Contraseña de prueba A7', HASH_5_1_1)).resolves.toBe(false);
  });

  it('mantiene el corte en 72 bytes de bcrypt 5.1.1', async () => {
    await expect(bcrypt.compare(LONG_PASSWORD, LONG_HASH_5_1_1)).resolves.toBe(true);
    await expect(bcrypt.compare(`${LONG_PASSWORD}!`, LONG_HASH_5_1_1)).resolves.toBe(true);
    await expect(bcrypt.compare('x'.repeat(71), LONG_HASH_5_1_1)).resolves.toBe(false);
  });

  it('lee el coste del hash antiguo y genera hashes $2b$ que verifica', async () => {
    expect(bcrypt.getRounds(HASH_5_1_1)).toBe(10);
    const hash = await bcrypt.hash(PASSWORD, 10);
    expect(hash).toMatch(/^\$2b\$10\$/);
    await expect(bcrypt.compare(PASSWORD, hash)).resolves.toBe(true);
  });
});
