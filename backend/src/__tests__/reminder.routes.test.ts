/**
 * Reminder Routes Tests
 *
 * Router real de /api/reminders (validación Zod incluida) con la autenticación y el
 * modelo simulados: comprueba el contrato HTTP que usa el frontend.
 */

import express from 'express';
import request from 'supertest';
import reminderRoutes from '../routes/reminderRoutes';
import { Reminder } from '../models/reminder';

jest.mock('../middleware/auth', () => ({
  authenticateToken: (req: express.Request, _res: express.Response, next: express.NextFunction) => {
    req.user = { id: 'u-1', email: 'u@test.com' };
    next();
  },
}));

jest.mock('../models/reminder', () => ({
  Reminder: {
    create: jest.fn(),
    findOneAndUpdate: jest.fn(),
  },
}));

const MockReminder = Reminder as jest.Mocked<typeof Reminder>;

const app = express();
app.use(express.json());
app.use('/api/reminders', reminderRoutes);

const futureIso = () => new Date(Date.now() + 86400000).toISOString();

describe('POST /api/reminders', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  // Cuerpo que envían Reminders.tsx y WeekViewPopup.tsx (L-02: 400 por statusId).
  it('creates the reminder with the status sent by the create form', async () => {
    const dateTime = futureIso();
    MockReminder.create.mockResolvedValue({ id: '550e8400-e29b-41d4-a716-446655440000' } as never);

    const res = await request(app).post('/api/reminders').send({
      title: 'Dentista',
      description: 'Revisión',
      dateTime,
      statusId: 2,
      hasTime: false,
      sendEmail: false,
    });

    expect(res.status).toBe(201);
    expect(MockReminder.create).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Dentista', userId: 'u-1', statusId: 2 })
    );
  });

  it('rejects a statusId outside 1..3 before reaching the controller', async () => {
    const res = await request(app).post('/api/reminders').send({
      title: 'Dentista',
      dateTime: futureIso(),
      statusId: 7,
    });

    expect(res.status).toBe(400);
    expect(MockReminder.create).not.toHaveBeenCalled();
  });
});

describe('PUT /api/reminders/:id', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  // Cuerpo de calendarService.updateReminder: camelCase y, al completar uno ya pasado,
  // una fecha anterior a hoy (C-23, F-02).
  it('updates a past reminder with the camelCase body sent by the frontend', async () => {
    MockReminder.findOneAndUpdate.mockResolvedValue({
      id: '550e8400-e29b-41d4-a716-446655440000',
    } as never);

    const res = await request(app).put('/api/reminders/550e8400-e29b-41d4-a716-446655440000').send({
      title: 'Dentista',
      description: 'Revisión',
      dateTime: '2020-01-01T10:00:00.000Z',
      statusId: 2,
      hasTime: true,
      sendEmail: false,
    });

    expect(res.status).toBe(200);
    expect(MockReminder.findOneAndUpdate).toHaveBeenCalledWith(
      { id: '550e8400-e29b-41d4-a716-446655440000', userId: 'u-1' },
      expect.objectContaining({
        dateTime: new Date('2020-01-01T10:00:00.000Z'),
        statusId: 2,
        hasTime: true,
        sendEmail: false,
      })
    );
  });
});
