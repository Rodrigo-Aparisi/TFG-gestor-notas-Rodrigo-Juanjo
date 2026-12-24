import { useCallback, useEffect, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { dayName, dayOf, isPending, timeOf } from '../components/Reminders/reminderDates';
import { calendarService } from '../services/api';
import { isSessionClosedError, sessionClosedError, tokenStore } from '../services/tokenStore';
import { undoToast } from '../services/undoToast';
import type { BatchItem, Reminder, ReminderChange, ReminderInput } from '../types';
import { getErrorCode, getErrorStatus, getFriendlyErrorMessage } from '../utils/errorMessages';

const PENDING = 1;
const DONE = 2;

const whenOf = ({ dateTime, hasTime, noticeBefore }: Reminder) => ({
  dateTime,
  hasTime,
  noticeBefore,
});

export type Change = Partial<ReminderChange>;
const listeners = new Set<(change: Change) => void>();
/** "Deshacer" puede pulsarse con otra página montada: el cambio llega a la que esté. */
const publish = (change: Change) => listeners.forEach(listener => listener(change));

interface Queue {
  last: Promise<unknown>;
  /** Cómo han quedado los que ha cambiado. */
  known: Map<string, Reminder>;
}
const queues = new Map<string, Queue>();
type Of = Pick<Reminder, 'id' | 'seriesId'>;
type Known = (id: string) => Reminder | undefined;
/**
 * Hace unos cambios y los publica. Los de un mismo recordatorio, o de una misma serie, van de uno en
 * uno: así la última respuesta que llega es siempre la más nueva, y quien espera su turno recibe lo
 * que han dejado los anteriores. Un cambio de varios espera a todos los que toca.
 */
const sendAll = <T extends Change>(
  of: readonly Of[],
  request: (known: Known) => Promise<T[]>
): Promise<T[]> => {
  const epoch = tokenStore.epoch();
  const sameSession = () => {
    if (epoch !== tokenStore.epoch()) throw sessionClosedError();
  };
  const keys = [...new Set(of.map(({ id, seriesId }) => seriesId ?? id))];
  const previous = keys.flatMap(key => queues.get(key) ?? []);
  const maps = keys.map(key => queues.get(key)?.known ?? new Map<string, Reminder>());
  const run = async () => {
    sameSession();
    const changes = await request(id => maps.find(map => map.has(id))?.get(id));
    sameSession();
    for (const change of changes) {
      const { reminder } = change;
      if (reminder) maps.forEach(map => map.set(reminder.id, reminder));
      publish(change);
    }
    return changes;
  };
  const turn = previous.length
    ? Promise.allSettled(previous.map(({ last }) => last)).then(run)
    : run();
  const clean = () => {
    for (const key of keys) if (queues.get(key)?.last === turn) queues.delete(key);
  };
  keys.forEach((key, index) => queues.set(key, { last: turn, known: maps[index]! }));
  void turn.then(clean, clean);
  return turn;
};
const send = async <T extends Change>(
  of: Of | null,
  request: (known: Known) => Promise<T>
): Promise<T> => (await sendAll(of ? [of] : [], async known => [await request(known)]))[0]!;

/** Avisa de cada cambio hecho en esta pestaña, venga de donde venga. */
export function useReminderChanges(apply: (change: Change) => void) {
  useEffect(() => {
    listeners.add(apply);
    return () => {
      listeners.delete(apply);
    };
  }, [apply]);
}

/** Lo que se puede hacer con un recordatorio desde cualquier página. `reload` vuelve a pedirlos. */
export function useReminderActions(reload: () => Promise<void>) {
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());
  const working = useRef(new Set<string>());

  /**
   * Un cambio de un clic: enseguida se ve hecho y, si falla, se dice y se vuelve a pedir la lista.
   * Devuelve si ha salido bien.
   */
  const quick = useCallback(
    async (ids: string[], failed: string, work: () => Promise<void>) => {
      // Dos pulsaciones seguidas son una.
      if (ids.some(id => working.current.has(id))) return false;
      const epoch = tokenStore.epoch();
      ids.forEach(id => working.current.add(id));
      setBusy(new Set(working.current));
      try {
        await work();
        return true;
      } catch (error) {
        if (!isSessionClosedError(error) && epoch === tokenStore.epoch()) {
          toast.error(getFriendlyErrorMessage(error, failed));
          void reload();
        }
        return false;
      } finally {
        ids.forEach(id => working.current.delete(id));
        setBusy(new Set(working.current));
      }
    },
    [reload]
  );

  const toggle = useCallback(
    (reminder: Reminder) =>
      quick([reminder.id], 'No se pudo cambiar el recordatorio', async () => {
        const completing = isPending(reminder);
        const setStatus = (statusId: number) =>
          send(reminder, () => calendarService.updateReminderStatus(reminder.id, statusId));
        const change = await setStatus(completing ? DONE : PENDING);
        if (!completing) return;
        const next = change.next && dayName(dayOf(change.next.dateTime), dayOf(new Date()));
        undoToast({
          id: 'undo-reminder',
          text: next ? `Completado. El siguiente: ${next.toLowerCase()}` : 'Completado',
          undo: async () => void (await setStatus(PENDING)),
          failed: 'No se pudo deshacer',
        });
      }),
    [quick]
  );

  /** Vuelve a avisar entonces. Deshacer lo deja como estaba. */
  const snooze = useCallback(
    (reminder: Reminder, until: Date) =>
      quick([reminder.id], 'No se pudo posponer el recordatorio', async () => {
        const setUntil = (value: Date | null) =>
          send(reminder, async () => ({
            reminder: await calendarService.snoozeReminder(reminder.id, value),
          }));
        await setUntil(until);
        const day = dayName(dayOf(until), dayOf(new Date())).toLowerCase();
        undoToast({
          id: 'undo-reminder',
          text: `Te lo recuerdo: ${day}, ${timeOf(until)}`,
          undo: async () => void (await setUntil(reminder.snoozedUntil)),
          failed: 'No se pudo deshacer',
        });
      }),
    [quick]
  );

  /** Varios de una vez, o ninguno. Deshacer deja cada uno como estaba. */
  const batch = useCallback(
    (reminders: readonly Reminder[], items: BatchItem[], text: string) =>
      quick(
        reminders.map(({ id }) => id),
        'No se pudieron cambiar los recordatorios',
        async () => {
          const before: BatchItem[] = [];
          const changes = await sendAll(reminders, known => {
            for (const item of items) {
              const old = known(item.id) ?? reminders.find(({ id }) => id === item.id);
              if ('statusId' in item) before.push({ id: item.id, statusId: PENDING });
              else if (old) before.push({ id: old.id, ...whenOf(old) });
            }
            return calendarService.batchReminders(items);
          });
          // Una fecha que alguien haya vuelto a cambiar después no se pisa.
          const moved = new Map(changes.map(({ reminder }) => [reminder.id, whenOf(reminder)]));
          const back = before.map(item =>
            'statusId' in item ? item : { ...item, expected: moved.get(item.id) }
          );
          undoToast({
            id: 'undo-reminder',
            text,
            undo: async () => {
              try {
                await sendAll(reminders, () => calendarService.batchReminders(back));
              } catch (error) {
                void reload();
                throw error;
              }
            },
            failed: 'No se pudo deshacer',
          });
        }
      ),
    [quick, reload]
  );

  const toggleStep = useCallback(
    (reminder: Reminder, stepId: string, done: boolean) =>
      quick([`${reminder.id}/${stepId}`], 'No se pudo cambiar el paso', async () => {
        await send(reminder, async () => ({
          reminder: await calendarService.setStep(reminder.id, stepId, done),
        }));
      }),
    [quick]
  );

  /** Lo vuelve a pedir, esté o no en la lista. Devuelve si todavía existe. */
  const refresh = useCallback(async (id: string, seriesId: string | null = null) => {
    try {
      await send({ id, seriesId }, async () => ({
        reminder: await calendarService.getReminder(id),
      }));
      return true;
    } catch (error) {
      // 400: lo que hay en la dirección no es un recordatorio.
      if ([400, 404].includes(getErrorStatus(error) ?? 0)) return false;
      throw error;
    }
  }, []);

  const create = useCallback(
    (input: ReminderInput) =>
      send(null, async () => ({ reminder: await calendarService.createReminder(input) })),
    []
  );
  /**
   * Guarda lo cambiado en el editor, que se calcula cuando le toca, sobre cómo hayan dejado el
   * recordatorio los cambios anteriores. El error lo enseña quien llama, que conserva lo escrito.
   */
  const save = useCallback(
    async (
      reminder: Reminder,
      inputFor: (latest: Reminder) => Partial<ReminderInput>,
      scope?: 'one'
    ) => {
      try {
        const change = await send(reminder, async (known): Promise<ReminderChange> => {
          const latest = known(reminder.id) ?? reminder;
          return calendarService.updateReminder(reminder.id, inputFor(latest), scope);
        });
        return change.reminder;
      } catch (error) {
        // La serie avanzó en otro sitio: el editor necesita saber cómo ha quedado esta vez.
        if (getErrorCode(error) === 'REMINDER_NOT_CURRENT')
          await refresh(reminder.id, reminder.seriesId).catch(() => false);
        throw error;
      }
    },
    [refresh]
  );

  /** En una serie hay que decir cuánto; uno suelto se borra y se puede deshacer. */
  const remove = useCallback(async (reminder: Reminder, scope?: 'one' | 'all') => {
    const { next, emailSent } = await send(reminder, async () => ({
      ...(await calendarService.deleteReminder(reminder.id, scope)),
      removedId: reminder.id,
    }));
    if (scope) {
      toast.success(
        next
          ? `Saltado. El siguiente: ${dayName(dayOf(next.dateTime), dayOf(new Date())).toLowerCase()}`
          : 'Repetición borrada'
      );
      return;
    }
    const { title, dateTime, hasTime, sendEmail, sendPush, statusId, noticeBefore, folderId } =
      reminder;
    undoToast({
      id: 'undo-reminder',
      text: 'Recordatorio borrado',
      undo: async () => {
        await send(reminder, async () => ({
          reminder: await calendarService.createReminder({
            title,
            description: reminder.description ?? '',
            dateTime,
            hasTime,
            sendEmail,
            sendPush,
            statusId,
            noticeBefore,
            folderId,
            noteId: reminder.note && !reminder.note.isDeleted ? reminder.noteId : null,
            steps: reminder.steps,
            restore: { emailSent, snoozedUntil: reminder.snoozedUntil },
          }),
        }));
      },
      failed: 'No se pudo recuperar el recordatorio',
    });
  }, []);

  return { busy, toggle, toggleStep, snooze, batch, refresh, create, save, remove };
}
