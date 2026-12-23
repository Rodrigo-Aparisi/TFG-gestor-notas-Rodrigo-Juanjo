import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { atTime, addDays, dayName, dayOf, isPending } from '../components/Reminders/reminderDates';
import { calendarService } from '../services/api';
import { isSessionClosedError, sessionClosedError, tokenStore } from '../services/tokenStore';
import { undoToast } from '../services/undoToast';
import type { Reminder, ReminderChange, ReminderInput } from '../types';
import { getErrorCode, getErrorStatus, getFriendlyErrorMessage } from '../utils/errorMessages';

const PENDING = 1;
const DONE = 2;

type Change = Partial<ReminderChange>;
const listeners = new Set<(change: Change) => void>();
/** "Deshacer" puede pulsarse con otra página montada: el cambio llega a la que esté. */
const publish = (change: Change) => listeners.forEach(listener => listener(change));

interface Queue {
  last: Promise<unknown>;
  /** Cómo han quedado los que ha cambiado. */
  known: Map<string, Reminder>;
}
const queues = new Map<string, Queue>();
/**
 * Hace un cambio y lo publica. Los de un mismo recordatorio, o de una misma serie, van de uno en
 * uno: así la última respuesta que llega es siempre la más nueva, y quien espera su turno recibe lo
 * que han dejado los anteriores.
 */
const send = <T extends Change>(
  of: Pick<Reminder, 'id' | 'seriesId'> | null,
  request: (known: Queue['known']) => Promise<T>
): Promise<T> => {
  const epoch = tokenStore.epoch();
  const sameSession = () => {
    if (epoch !== tokenStore.epoch()) throw sessionClosedError();
  };
  const run = async (known: Queue['known']) => {
    sameSession();
    const change = await request(known);
    sameSession();
    if (change.reminder) known.set(change.reminder.id, change.reminder);
    publish(change);
    return change;
  };
  if (!of) return run(new Map());
  const key = of.seriesId ?? of.id;
  const previous = queues.get(key);
  const known = previous?.known ?? new Map<string, Reminder>();
  const next = () => run(known);
  const turn = previous ? previous.last.then(next, next) : next();
  const clean = () => {
    if (queues.get(key)?.last === turn) queues.delete(key);
  };
  queues.set(key, { last: turn, known });
  void turn.then(clean, clean);
  return turn;
};

interface Wanted {
  /** Días que enseña la semana, los dos incluidos. */
  from?: string;
  to?: string;
  search: string;
  today: string;
}

/**
 * Los recordatorios que la página conoce, en una sola colección: todos los pendientes, los
 * completados que se han pedido, los de la semana que se mira y los encontrados.
 */
export function useReminders({ from, to, search, today }: Wanted) {
  const [items, setItems] = useState<ReadonlyMap<string, Reminder>>(new Map());
  const [loaded, setLoaded] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [more, setMore] = useState(false);
  const [doneNext, setDoneNext] = useState<string | null>(null);
  const [donePages, setDonePages] = useState(0);
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());
  const working = useRef(new Set<string>());

  const query = search.trim();
  const wanted = useRef({ from, to, query, donePages });
  wanted.current = { from, to, query, donePages };
  const request = useRef(0);
  // Una lista pedida antes de un cambio hecho aquí ya no vale.
  const changes = useRef(0);

  const load = useCallback(async (): Promise<void> => {
    const mine = ++request.current;
    const epoch = tokenStore.epoch();
    const current = () => mine === request.current && epoch === tokenStore.epoch();
    const seen = changes.current;
    const { from, to, query, donePages } = wanted.current;
    const doneUpTo = async () => {
      const reminders: Reminder[] = [];
      let next: string | null = null;
      for (let page = 0; page < donePages; page += 1) {
        const result = await calendarService.getDone(next);
        reminders.push(...result.reminders);
        next = result.next;
        if (!next || !current()) break;
      }
      return { reminders, next };
    };
    setLoading(true);
    try {
      const [pending, done, week, found] = await Promise.all([
        calendarService.getPending(),
        doneUpTo(),
        from && to
          ? calendarService.getReminders({
              startDate: atTime(from, '00:00'),
              endDate: atTime(addDays(to, 1), '00:00'),
            })
          : [],
        query ? calendarService.searchReminders(query) : [],
      ]);
      if (!current()) return;
      if (seen !== changes.current) return await load();
      const all = [...found, ...done.reminders, ...week, ...pending.reminders];
      setItems(new Map(all.map(reminder => [reminder.id, reminder])));
      setMore(pending.more);
      setDoneNext(done.next);
      setLoaded(true);
      setLoadError('');
    } catch (error) {
      if (!current() || isSessionClosedError(error)) return;
      setLoadError('No se pudieron cargar los recordatorios');
    }
    if (current()) setLoading(false);
  }, []);

  const first = useRef(true);
  useEffect(() => {
    // Al escribir en el buscador se espera a que pare; lo demás se pide ya.
    const wait = first.current || !query ? 0 : 250;
    first.current = false;
    const timer = window.setTimeout(() => void load(), wait);
    return () => window.clearTimeout(timer);
  }, [load, from, to, query, donePages, today]);
  useEffect(() => {
    const back = () => {
      if (document.visibilityState === 'visible') void load();
    };
    document.addEventListener('visibilitychange', back);
    return () => {
      document.removeEventListener('visibilitychange', back);
      request.current += 1;
    };
  }, [load]);

  const apply = useCallback(({ reminder, next, removedId }: Change) => {
    changes.current += 1;
    setItems(old => {
      const now = new Map(old);
      if (removedId) now.delete(removedId);
      if (reminder) now.set(reminder.id, reminder);
      if (next) now.set(next.id, next);
      return now;
    });
  }, []);
  useEffect(() => {
    listeners.add(apply);
    return () => {
      listeners.delete(apply);
    };
  }, [apply]);

  /** Un cambio de un clic: enseguida se ve hecho y, si falla, se dice y se vuelve a pedir la lista. */
  const quick = useCallback(
    async (id: string, failed: string, work: () => Promise<void>) => {
      // Dos pulsaciones seguidas son una.
      if (working.current.has(id)) return;
      const epoch = tokenStore.epoch();
      working.current.add(id);
      setBusy(new Set(working.current));
      try {
        await work();
      } catch (error) {
        if (!isSessionClosedError(error) && epoch === tokenStore.epoch()) {
          toast.error(getFriendlyErrorMessage(error, failed));
          void load();
        }
      } finally {
        working.current.delete(id);
        setBusy(new Set(working.current));
      }
    },
    [load]
  );

  const toggle = useCallback(
    (reminder: Reminder) =>
      quick(reminder.id, 'No se pudo cambiar el recordatorio', async () => {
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

  const toggleStep = useCallback(
    (reminder: Reminder, stepId: string, done: boolean) =>
      quick(`${reminder.id}/${stepId}`, 'No se pudo cambiar el paso', async () => {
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
    async (reminder: Reminder, inputFor: (latest: Reminder) => Partial<ReminderInput>) => {
      try {
        const change = await send(reminder, async (known): Promise<ReminderChange> => {
          const latest = known.get(reminder.id) ?? reminder;
          return calendarService.updateReminder(reminder.id, inputFor(latest));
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
    const { title, dateTime, hasTime, sendEmail, statusId, noticeBefore, folderId } = reminder;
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
            statusId,
            noticeBefore,
            folderId,
            noteId: reminder.note && !reminder.note.isDeleted ? reminder.noteId : null,
            steps: reminder.steps,
            restore: { emailSent },
          }),
        }));
      },
      failed: 'No se pudo recuperar el recordatorio',
    });
  }, []);

  const reminders = useMemo(() => [...items.values()], [items]);
  return {
    reminders,
    byId: items,
    loaded,
    loading,
    loadError,
    more,
    busy,
    /** Los completados se piden al abrirlos. `next`: hay más páginas. */
    done: {
      open: donePages > 0,
      more: doneNext !== null,
      show: () => setDonePages(1),
      hide: () => setDonePages(0),
      loadMore: () => setDonePages(pages => pages + 1),
    },
    reload: load,
    refresh,
    toggle,
    toggleStep,
    create,
    save,
    remove,
  };
}
export type RemindersData = ReturnType<typeof useReminders>;
