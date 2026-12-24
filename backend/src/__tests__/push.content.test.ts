import { digestNotice, reminderNotice, sharedNotice, templateNotice } from '../push/content';
import { isPushService, pushKeys } from '../push/transport';

const reminder = {
  id: '550e8400-e29b-41d4-a716-446655440000',
  title: 'Recoger el turrón',
  day: '2026-01-03',
  days: 0,
  time: '12:00',
  hasTime: true,
  folder: 'Casa',
};
const body = (over: Partial<typeof reminder>) =>
  reminderNotice({ ...reminder, ...over }, true, 't').message.body;

it.each([
  ['12:00 · Casa', {}],
  ['Mañana, 12:00 · Casa', { days: 1 }],
  ['3 ene, 12:00 · Casa', { days: 7 }],
  ['Hoy', { hasTime: false, folder: null as unknown as string }],
])('el recordatorio dice "%s"', (text, over) => {
  expect(body(over)).toBe(text);
});

it('con el título oculto ningún aviso cuenta nada', () => {
  const item = { title: 'Secreto', days: 0, time: '12:00', hasTime: true };
  const shared = { noteId: 'n', title: 'Secreto', actor: 'Marta', group: 'Piso' };
  const said = JSON.stringify([
    reminderNotice({ ...reminder, title: 'Secreto' }, false, 't'),
    digestNotice([item], false, 60),
    sharedNotice('shared_new', shared, false),
    sharedNotice('shared_changed', shared, false),
    templateNotice({ id: reminder.id, name: 'Secreto' }, false),
  ]);
  expect(said).not.toMatch(/Secreto|Marta|Piso|Casa|12:00/);
});

it('el resumen corta la lista y cuenta lo que falta', () => {
  const today = Array.from({ length: 6 }, (_, n) => ({
    title: `T${n}`,
    days: 0,
    time: `1${n}:00`,
    hasTime: n > 0,
  }));
  const late = { title: 'Viejo', days: -3, time: '09:00', hasTime: true };
  expect(digestNotice([late, late, ...today], true, 60)?.message).toMatchObject({
    title: 'Hoy, 6 recordatorios',
    body: 'T0\n11:00 T1\n12:00 T2\n13:00 T3\ny 2 más\nTe quedan 2 atrasados',
  });
  expect(digestNotice([late], true, 60)?.message).toMatchObject({
    title: 'Te queda 1 recordatorio atrasado',
    body: 'Viejo',
  });
  expect(digestNotice([], true, 60)).toBeNull();
});

it('el aviso más largo cabe en los 4 KB que admite el servicio', () => {
  const long = '🎄'.repeat(300);
  const items = Array.from({ length: 9 }, () => ({
    title: long,
    days: 0,
    time: '12:00',
    hasTime: true,
  }));
  for (const notice of [
    reminderNotice({ ...reminder, title: long, folder: long }, true, 'x'.repeat(43)),
    templateNotice({ id: reminder.id, name: long }, true),
    digestNotice([...items, { ...items[0], days: -1 }], true, 60),
  ]) {
    expect(Buffer.byteLength(JSON.stringify(notice?.message))).toBeLessThan(3900);
  }
});

it.each([
  ['https://fcm.googleapis.com/fcm/send/a', true],
  ['https://updates.push.services.mozilla.com/wpush/v2/a', true],
  ['https://web.push.apple.com/a', true],
  ['https://wns2-am3p.notify.windows.com/w/?token=a', true],
  ['http://fcm.googleapis.com/a', false],
  ['https://fcm.googleapis.com:8443/a', false],
  ['https://fcm.googleapis.com@127.0.0.1/a', false],
  ['https://fcm.googleapis.com.example.test/a', false],
  ['https://evilpush.apple.com/a', false],
  ['https://127.0.0.1/a', false],
  ['nada', false],
])('%s: %s', (endpoint, known) => {
  expect(isPushService(endpoint)).toBe(known);
});

describe('llaves del servidor', () => {
  const environment = { ...process.env };
  afterEach(() => {
    process.env = { ...environment };
  });
  it('sin las dos o sin una dirección https no hay avisos', () => {
    process.env.PUSH_PUBLIC_KEY = 'a';
    process.env.PUSH_PRIVATE_KEY = 'b';
    process.env.FRONTEND_URL = 'https://notas.example.test/x, https://otra.example.test';
    expect(pushKeys()).toEqual({
      publicKey: 'a',
      privateKey: 'b',
      subject: 'https://notas.example.test',
    });
    process.env.FRONTEND_URL = 'http://localhost:3000';
    expect(pushKeys()).toBeNull();
    process.env.FRONTEND_URL = 'https://notas.example.test';
    delete process.env.PUSH_PRIVATE_KEY;
    expect(pushKeys()).toBeNull();
  });
});
