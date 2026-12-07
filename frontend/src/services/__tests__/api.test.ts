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

describe('calendarService.updateReminder', () => {
  const editedReminder = {
    title: 'Dentista',
    description: 'Revisión',
    dateTime: '2020-01-01T10:00:00.000Z',
    statusId: 2,
    hasTime: true,
    sendEmail: false,
  };

  // Lo que devuelve Reminder.findOneAndUpdate (alias camelCase) serializado a JSON.
  const savedReminder = {
    id: 'r-1',
    title: 'Dentista',
    description: 'Revisión',
    dateTime: '2020-01-01T10:00:00.000Z',
    userId: 'u-1',
    statusId: 2,
    hasTime: true,
    sendEmail: false,
    createdAt: '2019-12-01T10:00:00.000Z',
    updatedAt: '2026-12-07T10:00:00.000Z',
  };

  it('sends the camelCase body that the backend validates', async () => {
    responseData = { reminder: savedReminder };

    await calendarService.updateReminder('r-1', editedReminder);

    expect(sent).toEqual([
      {
        method: 'put',
        url: 'http://api.test/api/reminders/r-1',
        body: {
          title: 'Dentista',
          description: 'Revisión',
          dateTime: '2020-01-01T10:00:00.000Z',
          statusId: 2,
          hasTime: true,
          sendEmail: false,
        },
      },
    ]);
  });

  it('maps the camelCase reminder returned by the backend', async () => {
    responseData = { reminder: savedReminder };

    const result = await calendarService.updateReminder('r-1', editedReminder);

    expect(result.reminder.dateTime).toEqual(new Date('2020-01-01T10:00:00.000Z'));
    expect(result.reminder).toMatchObject({
      id: 'r-1',
      statusId: 2,
      hasTime: true,
      sendEmail: false,
    });
  });
});

describe('calendarService.updateReminderStatus', () => {
  it('uses PATCH /reminders/:id/status, the route the backend declares', async () => {
    await calendarService.updateReminderStatus('r-1', 2);

    expect(sent).toEqual([
      { method: 'patch', url: 'http://api.test/api/reminders/r-1/status', body: { statusId: 2 } },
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
