import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { atTime, addDays } from '../components/Reminders/reminderDates';
import { calendarService } from '../services/api';
import { cached, unlessOffline } from '../services/offline/phone';
import { push } from '../services/push';
import { isSessionClosedError, tokenStore } from '../services/tokenStore';
import type { Reminder } from '../types';
import { useBackOnline } from './usePhone';
import { useReminderActions, useReminderChanges, type Change } from './useReminderActions';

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
  const [cut, setCut] = useState<Reminder | null>(null);
  const [doneNext, setDoneNext] = useState<string | null>(null);
  const [donePages, setDonePages] = useState(0);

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
        cached('reminders', () => calendarService.getPending()),
        unlessOffline(doneUpTo(), { reminders: [], next: null }),
        from && to
          ? unlessOffline(
              calendarService.getReminders({
                startDate: atTime(from, '00:00'),
                endDate: atTime(addDays(to, 1), '00:00'),
              }),
              []
            )
          : [],
        query ? unlessOffline(calendarService.searchReminders(query), []) : [],
      ]);
      if (!current()) return;
      if (seen !== changes.current) return await load();
      const all = [...found, ...done.reminders, ...week, ...pending.reminders];
      setItems(new Map(all.map(reminder => [reminder.id, reminder])));
      setCut((pending.more && pending.reminders[pending.reminders.length - 1]) || null);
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

  useBackOnline(() => void load());
  useEffect(() => push.onReminders(() => void load()), [load]);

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
  useReminderChanges(apply);
  const actions = useReminderActions(load);

  const reminders = useMemo(() => [...items.values()], [items]);
  return {
    reminders,
    byId: items,
    loaded,
    loading,
    loadError,
    more: cut !== null,
    /** Si no han llegado todos los pendientes, el último que llegó, como estaba al cargar. */
    cut,
    /** Los completados se piden al abrirlos. `next`: hay más páginas. */
    done: {
      open: donePages > 0,
      more: doneNext !== null,
      show: () => setDonePages(1),
      hide: () => setDonePages(0),
      loadMore: () => setDonePages(pages => pages + 1),
    },
    reload: load,
    ...actions,
  };
}
export type RemindersData = ReturnType<typeof useReminders>;
