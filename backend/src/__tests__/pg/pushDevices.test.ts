import { createTestDb, TestDb } from '../helpers/testDb';
import { createPushDevices, PushDevices } from '../../push/devices';
import { PushOutcome } from '../../push/transport';
import { createReminderService } from '../../reminders/service';
import { createSessionService } from '../../services/sessions';
import { readAccess } from '../../services/sessionCredentials';
import bcrypt from 'bcrypt';

let db: TestDb, svc: PushDevices, now: Date, user: string, outcome: PushOutcome;
let sessions: ReturnType<typeof createSessionService>;
const environment = { ...process.env };

beforeAll(async () => {
  db = await createTestDb();
  svc = createPushDevices(
    db.pool,
    () => now,
    async () => outcome
  );
  sessions = createSessionService(db.pool, () => now);
});
afterAll(async () => {
  await db?.drop();
});
beforeEach(async () => {
  await db.pool.query('TRUNCATE users CASCADE');
  now = new Date('2026-01-15T10:00:00Z');
  outcome = 'sent';
  process.env.PUSH_PUBLIC_KEY = 'publica';
  process.env.PUSH_PRIVATE_KEY = 'privada';
  process.env.FRONTEND_URL = 'https://notas.example.test';
  user = await account('ana');
});
afterEach(() => {
  process.env = { ...environment };
});

const rows = async (sql: string, values: unknown[] = []) => (await db.pool.query(sql, values)).rows;
const account = async (name: string): Promise<string> =>
  (
    await rows('INSERT INTO users(username,email,password) VALUES($1,$2,$3) RETURNING id', [
      name,
      `${name}@example.test`,
      await bcrypt.hash('Clave123', 4),
    ])
  )[0].id;
async function login(name = 'ana') {
  const { token, refresh } = await sessions.login(`${name}@example.test`, 'Clave123');
  return { token, refresh, id: readAccess(token, now).sid };
}
const phone = (name: string) => ({
  endpoint: `https://fcm.googleapis.com/${name}`,
  p256dh: 'p',
  auth: 'a',
  name,
});
const names = async (owner = user) =>
  (await svc.state(owner, undefined)).devices.map(({ name }) => name).sort();

it('activar deja los ajustes de serie y dice cuál es este aparato', async () => {
  expect(await svc.state(user, undefined)).toEqual({
    publicKey: 'publica',
    settings: null,
    devices: [],
  });
  const here = await login();
  const other = await login();
  await svc.register(user, here.id, phone('movil'));
  await svc.register(user, other.id, phone('tableta'));
  const state = await svc.state(user, here.id);
  expect(state.settings).toEqual({
    reminders: true,
    digest: true,
    sharedNew: true,
    sharedChanged: false,
    tasks: true,
    showTitle: true,
  });
  expect(state.devices).toMatchObject([
    { name: 'movil', current: true },
    { name: 'tableta', current: false },
  ]);
});

it('volver a registrarlo lo pone al día sin duplicarlo ni tocar los ajustes', async () => {
  const first = await svc.register(user, (await login()).id, phone('movil'));
  await svc.configure(user, { digest: false });
  const again = await svc.register(user, (await login()).id, { ...phone('movil'), p256dh: 'q' });
  expect(again).toBe(first);
  expect(await rows('SELECT p256dh FROM push_devices')).toEqual([{ p256dh: 'q' }]);
  expect((await svc.state(user, undefined)).settings).toMatchObject({ digest: false });
});

it('con otra cuenta en el mismo teléfono, la anterior deja de sonar en él', async () => {
  const berta = await account('berta');
  await svc.register(user, (await login()).id, phone('movil'));
  await svc.register(berta, (await login('berta')).id, phone('movil'));
  expect([await names(user), await names(berta)]).toEqual([[], ['movil']]);
});

it('dos cuentas a la vez en el mismo teléfono: queda una, con su propia sesión', async () => {
  const berta = await account('berta');
  const [ana, bertas] = [(await login()).id, (await login('berta')).id];
  for (let turn = 0; turn < 10; turn++) {
    const device = phone(`movil-${turn}`);
    await Promise.all([svc.register(user, ana, device), svc.register(berta, bertas, device)]);
  }
  expect(
    await rows(`SELECT d.name FROM push_devices d JOIN auth_sessions s ON s.id=d.session_id
      WHERE s.user_id<>d.user_id`)
  ).toEqual([]);
});

it('no se activa con una sesión cerrada, ajena o sin llaves en el servidor', async () => {
  const { id, refresh } = await login();
  const berta = await account('berta');
  await expect(svc.register(berta, id, phone('movil'))).rejects.toMatchObject({ statusCode: 401 });
  await sessions.logout(refresh);
  await expect(svc.register(user, id, phone('movil'))).rejects.toMatchObject({ statusCode: 401 });
  delete process.env.PUSH_PRIVATE_KEY;
  expect(() => svc.register(user, id, phone('movil'))).toThrow('no manda avisos');
  expect(await rows('SELECT 1 FROM push_devices')).toEqual([]);
});

it('pasado el tope se va el que hace más tiempo que no se usa', async () => {
  const { id } = await login();
  for (let n = 0; n <= 20; n++) {
    now = new Date(+now + 1000);
    await svc.register(user, id, phone(`a${n}`));
  }
  const left = await names();
  expect(left).toHaveLength(20);
  expect(left).not.toContain('a0');
});

it('el primer aparato pone también el teléfono en los pendientes con correo, y solo el primero', async () => {
  const reminders = createReminderService(db.pool, () => now);
  const make = (title: string, sendEmail: boolean) =>
    reminders.create(user, {
      title,
      dateTime: new Date('2026-01-15T17:00:00Z'),
      hasTime: true,
      sendEmail,
      sendPush: false,
      noticeBefore: 0,
    });
  const push = async () =>
    (await rows('SELECT title FROM reminders WHERE send_push ORDER BY title')).map(r => r.title);
  await make('Con correo', true);
  await make('Sin aviso', false);
  await svc.register(user, (await login()).id, phone('movil'));
  expect(await push()).toEqual(['Con correo']);
  expect(await rows('SELECT 1 FROM push_jobs WHERE next_attempt_at IS NOT NULL')).toHaveLength(1);
  await make('Solo correo', true);
  await svc.register(user, (await login()).id, phone('tableta'));
  expect(await push()).toEqual(['Con correo']);
});

it('registrar un aparato no da por enviado un correo que aún se reintenta', async () => {
  await createReminderService(db.pool, () => now).create(user, {
    title: 'Dentista',
    dateTime: new Date('2026-01-15T17:00:00Z'),
    hasTime: true,
    sendEmail: true,
    sendPush: false,
    noticeBefore: 60,
  });
  // 17:30 en Madrid: tocaba a las 17:00 y el correo todavía no ha podido salir.
  now = new Date('2026-01-15T16:30:00Z');
  await svc.register(user, (await login()).id, phone('movil'));
  const pending = 'sent_at IS NULL AND next_attempt_at IS NOT NULL';
  expect(await rows(`SELECT 1 FROM email_jobs WHERE ${pending}`)).toHaveLength(1);
  // El teléfono, en cambio, no avisa de algo que ya tocó antes de existir.
  expect(await rows(`SELECT 1 FROM push_jobs WHERE ${pending}`)).toHaveLength(0);
});

it('cerrar sesión apaga ese aparato; cambiar la contraseña, todos', async () => {
  const here = await login();
  const other = await login();
  await svc.register(user, here.id, phone('movil'));
  await svc.register(user, other.id, phone('tableta'));
  await sessions.logout(here.refresh, here.token);
  expect(await names()).toEqual(['tableta']);
  await sessions.updateAccount(readAccess(other.token, now), {
    currentPassword: 'Clave123',
    newPassword: 'Distinta456',
  });
  expect(await names()).toEqual([]);
});

it('si una llave de sesión se usa dos veces, su aparato deja de recibir', async () => {
  const { id, refresh } = await login();
  await svc.register(user, id, phone('movil'));
  await sessions.rotate(refresh);
  now = new Date(+now + 5001);
  await expect(sessions.rotate(refresh)).rejects.toMatchObject({ statusCode: 401 });
  expect(await names()).toEqual([]);
});

it('quitar y probar solo valen para los aparatos propios', async () => {
  const berta = await account('berta');
  const id = await svc.register(user, (await login()).id, phone('movil'));
  await svc.remove(berta, id);
  await expect(svc.test(berta, id)).rejects.toMatchObject({ statusCode: 404 });
  await expect(svc.test(user, id)).resolves.toBeUndefined();
  outcome = 'failed';
  await expect(svc.test(user, id)).rejects.toMatchObject({ statusCode: 503 });
  expect(await names()).toEqual(['movil']);
  outcome = 'gone';
  await expect(svc.test(user, id)).rejects.toMatchObject({ code: 'PUSH_GONE' });
  expect(await names()).toEqual([]);
});

it('no hay ajustes que cambiar hasta activar un aparato', async () => {
  await expect(svc.configure(user, { digest: false })).rejects.toMatchObject({ code: 'PUSH_OFF' });
});
