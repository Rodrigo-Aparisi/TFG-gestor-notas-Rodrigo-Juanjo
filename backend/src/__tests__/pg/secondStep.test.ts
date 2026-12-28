import bcrypt from 'bcrypt';
import { createPasskeyService } from '../../passkeys/service';
import { SecondStepRequiredError } from '../../secondStep/check';
import { createSecondStepService, removeSecondStep } from '../../secondStep/service';
import { cleanupSecondStepTickets } from '../../services/sessionCleanup';
import { AccessClaims, readAccess } from '../../services/sessionCredentials';
import { createSessionService } from '../../services/sessions';
import { createAuthenticator, RP_ID } from '../helpers/authenticator';
import { appCode, TEST_KEY, wrongCode } from '../helpers/secondStep';
import { createTestDb, TestDb } from '../helpers/testDb';

const PASSWORD = 'Clave1234';
const WRONG = { statusCode: 401, code: 'SECOND_STEP_WRONG' };
const GONE = { statusCode: 401, code: 'SECOND_STEP_EXPIRED' };
const LIMITED = { statusCode: 429, code: 'RATE_LIMITED' };
const saved = { ...process.env };
let db: TestDb;
let now: Date;
let sessions: ReturnType<typeof createSessionService>;
let steps: ReturnType<typeof createSecondStepService>;
let passkeys: ReturnType<typeof createPasskeyService>;

beforeAll(async () => {
  db = await createTestDb();
});
beforeEach(async () => {
  Object.assign(process.env, {
    PASSKEY_RP_ID: RP_ID,
    SECOND_STEP_KEY: TEST_KEY,
    RATE_LIMIT_LOGIN_MAX: '10',
  });
  await db.pool.query('TRUNCATE users,passkey_challenges CASCADE');
  now = new Date();
  sessions = createSessionService(db.pool, () => now);
  steps = createSecondStepService(db.pool, () => now);
  passkeys = createPasskeyService(db.pool, () => now);
});
afterAll(async () => {
  process.env = saved;
  await db.drop();
});

const later = (ms: number) => {
  now = new Date(now.getTime() + ms);
};
const requester = (c: AccessClaims) => ({ id: c.id, sessionId: c.sid, authVersion: c.ver });
async function account(name = 'ana') {
  const email = `${name}@example.test`;
  await db.pool.query('INSERT INTO users(username,email,password) VALUES($1,$2,$3)', [
    name,
    email,
    await bcrypt.hash(PASSWORD, 4),
  ]);
  const { token, refresh } = await sessions.login(email, PASSWORD);
  const claims = readAccess(token, now);
  return { email, claims, refresh, who: requester(claims) };
}
/** Una cuenta con el segundo paso encendido y la ventana siguiente ya empezada. */
async function protectedAccount(name = 'ana') {
  const a = await account(name);
  const setup = await steps.start(a.who, PASSWORD);
  await steps.confirm(a.who, appCode(setup.secret, now), setup.rescueCodes[0]);
  later(60_000);
  return { ...a, ...setup };
}
async function ticketFor(email: string): Promise<string> {
  const error = await sessions.login(email, PASSWORD).then(
    () => null,
    e => e
  );
  expect(error).toBeInstanceOf(SecondStepRequiredError);
  return error.ticket;
}
const count = async (table: string, where = 'true') =>
  (await db.pool.query(`SELECT count(*)::int n FROM ${table} WHERE ${where}`)).rows[0].n;

describe('encenderlo', () => {
  it('sin confirmar no protege ni estorba, y confirmado pide el código y avisa', async () => {
    const a = await account();
    const setup = await steps.start(a.who, PASSWORD);
    expect(new Set(setup.rescueCodes).size).toBe(10);
    await expect(sessions.login(a.email, PASSWORD)).resolves.toMatchObject({
      token: expect.any(String),
    });
    expect(await steps.status(a.who.id)).toMatchObject({ available: true, enabled: false });
    await steps.confirm(a.who, appCode(setup.secret, now), setup.rescueCodes[3].toLowerCase());
    expect(await steps.status(a.who.id)).toEqual({
      available: true,
      enabled: true,
      since: now,
      rescueLeft: 10,
    });
    expect(await count('email_jobs', "kind='second_step_on'")).toBe(1);
    await ticketFor(a.email);
  });

  it('no se enciende sin la contraseña, el código, un código de rescate suyo y dentro del plazo', async () => {
    const a = await account();
    await expect(steps.start(a.who, 'otra')).rejects.toMatchObject({ statusCode: 403 });
    const { secret, rescueCodes } = await steps.start(a.who, PASSWORD);
    await expect(
      steps.confirm(a.who, wrongCode(secret, now), rescueCodes[0])
    ).rejects.toMatchObject({ code: 'SECOND_STEP_WRONG' });
    await expect(
      steps.confirm(a.who, appCode(secret, now), 'AAAA-AAAA-AAAA-AAAA')
    ).rejects.toMatchObject({ code: 'SECOND_STEP_RESCUE_WRONG' });
    later(900_000);
    await expect(steps.confirm(a.who, appCode(secret, now), rescueCodes[0])).rejects.toMatchObject({
      code: 'SECOND_STEP_SETUP_EXPIRED',
    });
    expect(await count('second_steps', 'enabled_at IS NOT NULL')).toBe(0);
  });

  it('empezar otra vez deja sin valor el secreto anterior, y encendido no se puede empezar', async () => {
    const a = await account();
    const first = await steps.start(a.who, PASSWORD);
    const second = await steps.start(a.who, PASSWORD);
    await expect(
      steps.confirm(a.who, appCode(first.secret, now), second.rescueCodes[0])
    ).rejects.toMatchObject({ code: 'SECOND_STEP_WRONG' });
    await steps.confirm(a.who, appCode(second.secret, now), second.rescueCodes[0]);
    const on = { statusCode: 409, code: 'SECOND_STEP_ON' };
    await expect(steps.start(a.who, PASSWORD)).rejects.toMatchObject(on);
    await expect(
      steps.confirm(a.who, appCode(second.secret, now, 1), second.rescueCodes[0])
    ).rejects.toMatchObject(on);
  });

  it('cierra las demás sesiones, abiertas solo con la contraseña, y deja la que lo enciende', async () => {
    const a = await account();
    const other = await sessions.login(a.email, PASSWORD);
    const { sid } = readAccess(other.token, now);
    await db.pool.query(
      `INSERT INTO push_devices(user_id,session_id,kind,name,endpoint,p256dh,auth)
       VALUES($1,$2,'web','Otro','https://push.example.test/otro','p','a')`,
      [a.who.id, sid]
    );
    const setup = await steps.start(a.who, PASSWORD);
    await steps.confirm(a.who, appCode(setup.secret, now), setup.rescueCodes[0]);
    await expect(sessions.rotate(other.refresh)).rejects.toMatchObject({ statusCode: 401 });
    expect(await count('push_devices')).toBe(0);
    await expect(sessions.rotate(a.refresh)).resolves.toMatchObject({ token: expect.any(String) });
  });

  it('sin clave en el servidor no se ofrece ni se puede empezar', async () => {
    const a = await account();
    process.env.SECOND_STEP_KEY = '';
    expect(await steps.status(a.who.id)).toMatchObject({ available: false, enabled: false });
    await expect(steps.start(a.who, PASSWORD)).rejects.toMatchObject({ statusCode: 404 });
  });

  it('en la base no queda ni el secreto ni un código de rescate legibles', async () => {
    const a = await account();
    const { secret, rescueCodes } = await steps.start(a.who, PASSWORD);
    const rows = await db.pool.query(
      `SELECT encode(s.secret,'escape')||encode(s.secret,'hex') AS kept,
              (SELECT string_agg(r::text,' ') FROM second_step_rescue r) AS rescue FROM second_steps s`
    );
    const text = JSON.stringify(rows.rows);
    expect(text).not.toContain(secret);
    for (const code of rescueCodes) {
      expect(text).not.toContain(code);
      expect(text).not.toContain(code.replace(/-/g, ''));
    }
  });
});

describe('entrar', () => {
  it('la contraseña sola no abre sesión; con el código sí, y ni el código ni el vale repiten', async () => {
    const a = await protectedAccount();
    const before = await count('auth_sessions');
    const ticket = await ticketFor(a.email);
    const spare = await ticketFor(a.email);
    expect(await count('auth_sessions')).toBe(before);
    const code = appCode(a.secret, now);
    const opened = await sessions.finishLogin(ticket, code);
    expect(readAccess(opened.token, now).id).toBe(a.who.id);
    expect(await count('auth_sessions')).toBe(before + 1);
    await expect(sessions.finishLogin(ticket, appCode(a.secret, now, 1))).rejects.toMatchObject(
      GONE
    );
    await expect(sessions.finishLogin(spare, code)).rejects.toMatchObject(WRONG);
  });

  it('dos entradas a la vez con el mismo código: solo entra una', async () => {
    const a = await protectedAccount();
    const tickets = [await ticketFor(a.email), await ticketFor(a.email)];
    const code = appCode(a.secret, now);
    const results = await Promise.allSettled(tickets.map(t => sessions.finishLogin(t, code)));
    expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(1);
  });

  it('un código de rescate entra una sola vez, aunque falte la clave del servidor', async () => {
    const a = await protectedAccount();
    delete process.env.SECOND_STEP_KEY;
    await expect(
      sessions.finishLogin(await ticketFor(a.email), appCode(a.secret, now))
    ).rejects.toMatchObject({ statusCode: 503, code: 'SECOND_STEP_UNAVAILABLE' });
    const typed = a.rescueCodes[1].toLowerCase().replace(/-/g, ' ');
    await expect(sessions.finishLogin(await ticketFor(a.email), typed)).resolves.toBeTruthy();
    await expect(sessions.finishLogin(await ticketFor(a.email), typed)).rejects.toMatchObject(
      WRONG
    );
    expect((await steps.status(a.who.id)).rescueLeft).toBe(9);
  });

  it('el vale caduca a los cinco minutos y al quinto fallo', async () => {
    const a = await protectedAccount();
    const old = await ticketFor(a.email);
    later(300_000);
    await expect(sessions.finishLogin(old, appCode(a.secret, now))).rejects.toMatchObject(GONE);
    const ticket = await ticketFor(a.email);
    for (let i = 0; i < 4; i++) {
      await expect(sessions.finishLogin(ticket, wrongCode(a.secret, now))).rejects.toMatchObject(
        WRONG
      );
    }
    await expect(sessions.finishLogin(ticket, wrongCode(a.secret, now))).rejects.toMatchObject(
      GONE
    );
    await expect(sessions.finishLogin(ticket, appCode(a.secret, now))).rejects.toMatchObject(GONE);
  });

  it('los fallos cuentan por cuenta aunque cambie el vale: se bloquea, avisa una vez y el rescate entra', async () => {
    const a = await protectedAccount();
    for (let i = 0; i < 10; i++) {
      const ticket = await ticketFor(a.email);
      await expect(sessions.finishLogin(ticket, wrongCode(a.secret, now))).rejects.toMatchObject(
        WRONG
      );
    }
    const ticket = await ticketFor(a.email);
    await expect(sessions.finishLogin(ticket, appCode(a.secret, now))).rejects.toMatchObject(
      LIMITED
    );
    expect(await count('email_jobs', "kind='second_step_blocked'")).toBe(1);
    await expect(sessions.finishLogin(ticket, a.rescueCodes[2])).resolves.toBeTruthy();
    const { failures_until } = (await db.pool.query('SELECT failures_until FROM second_steps'))
      .rows[0];
    now = new Date(failures_until.getTime() + 1000);
    await expect(
      sessions.finishLogin(await ticketFor(a.email), appCode(a.secret, now))
    ).resolves.toBeTruthy();
  });

  it('un vale no vale para otra cuenta, y el secreto cifrado de una tampoco sirve en otra', async () => {
    const a = await protectedAccount('ana');
    const b = await protectedAccount('blas');
    await expect(
      sessions.finishLogin(await ticketFor(a.email), appCode(b.secret, now))
    ).rejects.toMatchObject(WRONG);
    await expect(
      sessions.finishLogin(await ticketFor(a.email), b.rescueCodes[1])
    ).rejects.toMatchObject(WRONG);
    await db.pool.query(
      'UPDATE second_steps SET secret=(SELECT secret FROM second_steps WHERE user_id=$1) WHERE user_id=$2',
      [b.who.id, a.who.id]
    );
    await expect(
      sessions.finishLogin(await ticketFor(a.email), appCode(b.secret, now))
    ).rejects.toMatchObject({ code: 'SECOND_STEP_UNAVAILABLE' });
  });

  it('cambiar la contraseña anula los vales pendientes y no apaga el segundo paso', async () => {
    const a = await protectedAccount();
    const ticket = await ticketFor(a.email);
    await sessions.updateAccount(a.claims, {
      currentPassword: PASSWORD,
      newPassword: 'Clave5678',
    });
    await expect(sessions.finishLogin(ticket, appCode(a.secret, now))).rejects.toMatchObject(GONE);
    await expect(sessions.login(a.email, 'Clave5678')).rejects.toBeInstanceOf(
      SecondStepRequiredError
    );
  });

  it('con passkey se entra sin código', async () => {
    const a = await account();
    const device = createAuthenticator();
    const options = await passkeys.addOptions(a.who, PASSWORD);
    await passkeys.add(a.who, { name: 'Portátil', response: device.add(options) });
    const setup = await steps.start(a.who, PASSWORD);
    await steps.confirm(a.who, appCode(setup.secret, now), setup.rescueCodes[0]);
    await expect(
      passkeys.enter(device.enter(await passkeys.enterOptions()))
    ).resolves.toMatchObject({ token: expect.any(String) });
  });
});

describe('con la sesión abierta', () => {
  it('apagarlo pide contraseña y código, avisa, y después basta la contraseña', async () => {
    const a = await protectedAccount();
    const good = appCode(a.secret, now);
    await expect(steps.disable(a.who, 'otra', good)).rejects.toMatchObject({ statusCode: 403 });
    await expect(steps.disable(a.who, PASSWORD, wrongCode(a.secret, now))).rejects.toMatchObject({
      statusCode: 403,
      code: 'SECOND_STEP_WRONG',
    });
    expect((await db.pool.query('SELECT failures FROM second_steps')).rows[0].failures).toBe(1);
    await steps.disable(a.who, PASSWORD, good);
    expect(await count('email_jobs', "kind='second_step_off'")).toBe(1);
    expect(await count('second_step_rescue')).toBe(0);
    await expect(sessions.login(a.email, PASSWORD)).resolves.toBeTruthy();
    await expect(steps.disable(a.who, PASSWORD, good)).rejects.toMatchObject({
      code: 'SECOND_STEP_OFF',
    });
  });

  it('unos códigos de rescate nuevos anulan los anteriores', async () => {
    const a = await protectedAccount();
    const fresh = await steps.newRescue(a.who, PASSWORD, a.rescueCodes[0]);
    expect(fresh).toHaveLength(10);
    expect((await steps.status(a.who.id)).rescueLeft).toBe(10);
    await expect(
      sessions.finishLogin(await ticketFor(a.email), a.rescueCodes[1])
    ).rejects.toMatchObject(WRONG);
    await expect(sessions.finishLogin(await ticketFor(a.email), fresh[1])).resolves.toBeTruthy();
  });

  it('añadir una passkey pide también el código', async () => {
    const a = await protectedAccount();
    await expect(passkeys.addOptions(a.who, PASSWORD)).rejects.toMatchObject({
      statusCode: 403,
      code: 'SECOND_STEP_CODE_NEEDED',
    });
    await expect(
      passkeys.addOptions(a.who, PASSWORD, wrongCode(a.secret, now))
    ).rejects.toMatchObject({ code: 'SECOND_STEP_WRONG' });
    expect(await count('passkey_challenges')).toBe(0);
    const options = await passkeys.addOptions(a.who, PASSWORD, appCode(a.secret, now));
    const response = createAuthenticator().add(options);
    await expect(passkeys.add(a.who, { name: 'Móvil', response })).resolves.toBeTruthy();
  });
});

it('una passkey empezada antes de encenderlo no se termina después sin el código', async () => {
  const a = await account();
  const device = createAuthenticator();
  const response = device.add(await passkeys.addOptions(a.who, PASSWORD));
  const setup = await steps.start(a.who, PASSWORD);
  await steps.confirm(a.who, appCode(setup.secret, now), setup.rescueCodes[0]);
  await expect(passkeys.add(a.who, { name: 'Portátil', response })).rejects.toMatchObject({
    code: 'PASSKEY_REJECTED',
  });
  expect(await count('passkeys')).toBe(0);
});

it('quien administra el servidor puede quitarlo, y la persona recibe el aviso', async () => {
  const a = await protectedAccount();
  expect(await removeSecondStep(db.pool, 'nadie@example.test')).toBe(false);
  expect(await removeSecondStep(db.pool, ` ${a.email.toUpperCase()} `, () => now)).toBe(true);
  expect(await removeSecondStep(db.pool, a.email)).toBe(false);
  expect(await count('email_jobs', "kind='second_step_off'")).toBe(1);
  await expect(sessions.login(a.email, PASSWORD)).resolves.toBeTruthy();
});

it('la limpieza borra vales y encendidos caducados, y nada de quien lo tiene encendido', async () => {
  const a = await protectedAccount('ana');
  const b = await account('blas');
  await ticketFor(a.email);
  await steps.start(b.who, PASSWORD);
  expect(await cleanupSecondStepTickets(db.pool, () => now)).toBe(0);
  later(900_000);
  expect(await cleanupSecondStepTickets(db.pool, () => now, 1)).toBe(2);
  expect(await count('second_step_tickets')).toBe(0);
  expect(await count('second_steps')).toBe(1);
  expect(await count('second_step_rescue')).toBe(10);
});
