/**
 * API service tests
 *
 * Las peticiones salen por la instancia real de axios (interceptores incluidos) y se
 * capturan en el adaptador, sin red: se comprueba método, URL final y cuerpo enviados.
 */

import { AxiosAdapter } from 'axios';
import api, { calendarService, noteService } from '../api';

interface SentRequest {
  method?: string;
  url: string;
  body: unknown;
}

let sent: SentRequest[];
let responseData: unknown;

const captureAdapter: AxiosAdapter = async config => {
  sent.push({
    method: config.method,
    url: api.getUri(config),
    body: typeof config.data === 'string' ? JSON.parse(config.data) : config.data,
  });
  return { data: responseData, status: 200, statusText: 'OK', headers: {}, config };
};

beforeEach(() => {
  sent = [];
  responseData = {};
  api.defaults.baseURL = 'http://api.test/api';
  api.defaults.adapter = captureAdapter;
});

describe('calendarService', () => {
  const at = '2026-12-24T09:00:00.000Z';
  const wire = (id: string) => ({
    id,
    title: 'Dentista',
    description: '',
    dateTime: at,
    hasTime: true,
    sendEmail: false,
    sendPush: false,
    snoozedUntil: null,
    statusId: 1,
    noticeBefore: null,
    folderId: null,
    noteId: null,
    note: null,
    steps: [],
    seriesId: null,
    repeat: null,
    createdAt: at,
    updatedAt: at,
  });
  const parsed = (id: string) => ({
    ...wire(id),
    dateTime: new Date(at),
    createdAt: new Date(at),
    updatedAt: new Date(at),
  });
  const base = 'http://api.test/api/reminders';

  it('asks for the pending ones, a page of the done ones, a range and a search', async () => {
    responseData = { reminders: [wire('a')], more: false, next: '2026_x' };

    expect((await calendarService.getPending()).reminders).toEqual([parsed('a')]);
    expect(await calendarService.getDone('2025 y')).toMatchObject({
      reminders: [parsed('a')],
      next: '2026_x',
    });
    await calendarService.getDone();
    const range = { startDate: new Date(at), endDate: new Date(at) };
    expect(await calendarService.getReminders(range)).toEqual([parsed('a')]);
    expect(await calendarService.searchReminders('a b')).toEqual([parsed('a')]);

    expect(sent.map(request => request.url)).toEqual([
      `${base}/pending`,
      `${base}/done?cursor=2025+y`,
      `${base}/done`,
      `${base}?startDate=${at}&endDate=${at}`,
      `${base}/search?query=a+b`,
    ]);
  });

  it('sends every field of a new reminder', async () => {
    responseData = { reminder: wire('a') };
    const input = {
      title: 'Dentista',
      description: 'Revisión',
      dateTime: new Date(at),
      hasTime: true,
      sendEmail: true,
      noticeBefore: 60,
      folderId: 3,
      noteId: 'n-1',
      steps: [{ id: 's', text: 'Llamar', done: false }],
      repeat: { freq: 'weekly' as const, every: 2, days: [1, 4], until: null },
    };

    expect(await calendarService.createReminder(input)).toEqual(parsed('a'));
    expect(sent).toEqual([{ method: 'post', url: base, body: { ...input, dateTime: at } }]);
  });

  it('an update sends only what changes and returns the next one of the series', async () => {
    responseData = { reminder: wire('a'), next: wire('b'), removedId: 'c' };

    const change = await calendarService.updateReminder('a', { title: 'Otro', repeat: null });

    expect(sent).toEqual([
      { method: 'put', url: `${base}/a`, body: { title: 'Otro', repeat: null } },
    ]);
    expect(change).toEqual({ reminder: parsed('a'), next: parsed('b'), removedId: 'c' });
  });

  it('changes the status and one step', async () => {
    responseData = { reminder: wire('a'), next: wire('b') };

    expect(await calendarService.updateReminderStatus('a', 2)).toEqual({
      reminder: parsed('a'),
      next: parsed('b'),
    });
    expect(await calendarService.setStep('a', 's', true)).toEqual(parsed('a'));
    expect(sent).toEqual([
      { method: 'patch', url: `${base}/a/status`, body: { statusId: 2 } },
      { method: 'patch', url: `${base}/a/steps/s`, body: { done: true } },
    ]);
  });

  it('asks for one by its id', async () => {
    responseData = { reminder: wire('a') };
    expect(await calendarService.getReminder('a')).toEqual(parsed('a'));
    expect(sent.map(request => [request.method, request.url])).toEqual([['get', `${base}/a`]]);
  });

  it('deletes one on its own or says how much of a series', async () => {
    responseData = { message: 'ok', emailSent: true };
    expect(await calendarService.deleteReminder('a')).toEqual({ emailSent: true });
    responseData = { message: 'ok', next: wire('b'), emailSent: false };
    expect(await calendarService.deleteReminder('a', 'one')).toEqual({
      next: parsed('b'),
      emailSent: false,
    });
    expect(sent.map(request => [request.method, request.url])).toEqual([
      ['delete', `${base}/a`],
      ['delete', `${base}/a?scope=one`],
    ]);
  });
});

describe('noteService.emptyTrash', () => {
  // L-04: llamaba a /trash/empty, que no existe (404); la ruta cuelga de /api/notes.
  it('calls DELETE /notes/trash/empty', async () => {
    await noteService.emptyTrash();

    expect(sent).toEqual([
      { method: 'delete', url: 'http://api.test/api/notes/trash/empty', body: undefined },
    ]);
  });
});
