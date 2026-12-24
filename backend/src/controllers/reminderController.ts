import { Request, Response } from 'express';
import { UnauthorizedError } from '../errors/AppError';
import { BodyRequest, queryInput } from '../middleware/validate';
import { reminderService } from '../reminders/service';
import { reminderRangeQuery, reminderSearchQuery } from '../validation/schemas/operations.schema';
import * as schema from '../validation/schemas/reminder.schema';

// Las rutas validan antes de llegar aquí y `asyncHandler` recoge los errores: esto solo traduce
// entre HTTP y el servicio.

function userId(req: { user?: Request['user'] }): string {
  if (!req.user?.id) {
    throw new UnauthorizedError('Usuario no autenticado');
  }
  return req.user.id;
}

export const reminderController = {
  async getReminders(req: Request, res: Response) {
    const user = userId(req);
    const { startDate, endDate } = queryInput(req, reminderRangeQuery);
    const reminders = await reminderService.range(user, new Date(startDate), new Date(endDate));
    res.json({ reminders });
  },

  async getPendingReminders(req: Request, res: Response) {
    res.json(await reminderService.pending(userId(req)));
  },

  async getDoneReminders(req: Request, res: Response) {
    const user = userId(req);
    const { cursor } = queryInput(req, schema.doneRemindersQuery);
    res.json(await reminderService.done(user, cursor ?? null));
  },

  async searchReminders(req: Request, res: Response) {
    const user = userId(req);
    const { query, startDate, endDate } = queryInput(req, reminderSearchQuery);
    const reminders = await reminderService.search(
      user,
      query,
      startDate ? new Date(startDate) : undefined,
      endDate ? new Date(endDate) : undefined
    );
    res.json({ success: true, reminders });
  },

  async getReminder(req: Request, res: Response) {
    res.json({ reminder: await reminderService.get(userId(req), req.params.id) });
  },

  async getNoteReminders(req: Request, res: Response) {
    res.json({ reminders: await reminderService.ofNote(userId(req), req.params.noteId) });
  },

  async batchReminders(req: BodyRequest<typeof schema.batchRemindersSchema>, res: Response) {
    const items = req.body.items.map(item =>
      'dateTime' in item
        ? {
            ...item,
            dateTime: new Date(item.dateTime),
            expected: item.expected && {
              ...item.expected,
              dateTime: new Date(item.expected.dateTime),
            },
          }
        : item
    );
    res.json({ changes: await reminderService.batch(userId(req), items) });
  },

  async createReminder(req: BodyRequest<typeof schema.createReminderSchema>, res: Response) {
    const { restore } = req.body;
    const reminder = await reminderService.create(userId(req), {
      ...req.body,
      dateTime: new Date(req.body.dateTime),
      restore: restore && {
        ...restore,
        snoozedUntil: restore.snoozedUntil ? new Date(restore.snoozedUntil) : null,
      },
    });
    res.status(201).json({ reminder });
  },

  async updateReminder(req: BodyRequest<typeof schema.updateReminderSchema>, res: Response) {
    const { dateTime, scope, ...rest } = req.body;
    const patch = { ...rest, ...(dateTime !== undefined && { dateTime: new Date(dateTime) }) };
    res.json(await reminderService.update(userId(req), req.params.id, patch, scope));
  },

  async snoozeReminder(req: BodyRequest<typeof schema.snoozeReminderSchema>, res: Response) {
    const until = req.body.until === null ? null : new Date(req.body.until);
    res.json({ reminder: await reminderService.snooze(userId(req), req.params.id, until) });
  },

  async updateReminderStatus(
    req: BodyRequest<typeof schema.updateReminderStatusSchema>,
    res: Response
  ) {
    res.json(await reminderService.setStatus(userId(req), req.params.id, req.body.statusId));
  },

  async updateReminderStep(
    req: BodyRequest<typeof schema.updateReminderStepSchema>,
    res: Response
  ) {
    const { id, stepId } = req.params;
    const reminder = await reminderService.setStep(userId(req), id, stepId, req.body.done);
    res.json({ reminder });
  },

  async deleteReminder(req: Request, res: Response) {
    const user = userId(req);
    const { scope } = queryInput(req, schema.deleteReminderQuery);
    const removed = await reminderService.remove(user, req.params.id, scope);
    res.json({ message: 'Recordatorio eliminado', ...removed });
  },
};
