import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { byDate, dayOf, dueOf, isPending } from '../components/Reminders/reminderDates';
import { calendarService } from '../services/api';
import { cached } from '../services/offline/phone';
import { push } from '../services/push';
import { tokenStore } from '../services/tokenStore';
import type { Reminder } from '../types';
import { useBackOnline } from './usePhone';
import { useReminderActions, useReminderChanges, type Change } from './useReminderActions';

/**
 * Los recordatorios de un día, también los que se completan mientras se mira. `null`: ninguno.
 * Si no se pueden leer no sale ninguno y no se avisa: son un añadido a la nota del día.
 */
export function useDayReminders(day: string | null) {
  const [items, setItems] = useState<ReadonlyMap<string, Reminder>>(new Map());
  const request = useRef(0);
  // Una lista pedida antes de un cambio hecho aquí ya no vale.
  const changes = useRef(0);
  const wanted = day !== null;

  const load = useCallback(async (): Promise<void> => {
    const mine = ++request.current;
    if (!wanted) return;
    const epoch = tokenStore.epoch();
    const seen = changes.current;
    try {
      const { reminders } = await cached('reminders', () => calendarService.getPending());
      if (mine !== request.current || epoch !== tokenStore.epoch()) return;
      if (seen !== changes.current) return await load();
      setItems(
        old =>
          new Map([
            ...[...old].filter(([, one]) => !isPending(one)),
            ...reminders.map(one => [one.id, one] as const),
          ])
      );
    } catch {
      // Se queda lo que hubiera.
    }
  }, [wanted]);

  useEffect(() => {
    void load();
    const back = () => {
      if (document.visibilityState === 'visible') void load();
    };
    document.addEventListener('visibilitychange', back);
    const stop = push.onReminders(() => void load());
    return () => {
      document.removeEventListener('visibilitychange', back);
      stop();
      request.current += 1;
    };
  }, [load]);
  useBackOnline(load);

  const apply = useCallback(({ reminder, next, removedId }: Change) => {
    changes.current += 1;
    setItems(old => {
      const now = new Map(old);
      if (removedId) now.delete(removedId);
      for (const one of [reminder, next]) if (one) now.set(one.id, one);
      return now;
    });
  }, []);
  useReminderChanges(apply);
  const { busy, toggle } = useReminderActions(load);

  const reminders = useMemo(
    () => [...items.values()].filter(one => dayOf(dueOf(one).dateTime) === day).sort(byDate),
    [items, day]
  );
  return { reminders, busy, toggle };
}
