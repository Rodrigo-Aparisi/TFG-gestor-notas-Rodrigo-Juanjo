jest.mock('../email/jobs', () => ({ syncReminderJob: jest.fn().mockResolvedValue(undefined) }));
jest.mock('../utils/db', () => ({
  withTransaction: (work: (client: unknown) => unknown) =>
    work(jest.requireMock('../database').pool),
}));
/**
 * Reminder Model Tests
 *
 * Consulta que emite Reminder.findOneAndUpdate contra un pool simulado.
 */

import { Reminder } from '../models/reminder';
import { pool } from '../database';

jest.mock('../database', () => ({
  pool: {
    query: jest.fn(),
  },
}));

const mockQuery = pool.query as jest.Mock;

// Fila tal y como la devuelve el RETURNING del modelo (alias camelCase).
const returnedRow = {
  id: 'r-1',
  title: 'Dentista',
  description: 'Revisión',
  dateTime: new Date('2030-01-01T10:00:00.000Z'),
  userId: 'u-1',
  statusId: 2,
  hasTime: true,
  sendEmail: true,
  createdAt: new Date('2029-12-01T10:00:00.000Z'),
  updatedAt: new Date('2029-12-02T10:00:00.000Z'),
};

describe('Reminder.findOneAndUpdate', () => {
  beforeEach(() => {
    mockQuery.mockReset();
    mockQuery.mockResolvedValue({ rows: [returnedRow], rowCount: 1 });
  });

  // C-24: un cambio solo de estado ponía has_time a NULL y el recordatorio dejaba de enviarse.
  it('keeps has_time when the update does not include hasTime', async () => {
    await Reminder.findOneAndUpdate({ id: 'r-1', userId: 'u-1' }, { statusId: 2 });

    const [sql, params] = mockQuery.mock.calls[0];
    expect(sql).toMatch(/has_time\s*=\s*COALESCE\(\$5,\s*has_time\)/);
    expect(params[4]).toBeUndefined();
  });

  it('writes hasTime false when it is sent explicitly', async () => {
    await Reminder.findOneAndUpdate({ id: 'r-1', userId: 'u-1' }, { hasTime: false });

    const [, params] = mockQuery.mock.calls[0];
    expect(params[4]).toBe(false);
  });
});
