import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { byDate, isPending } from '../components/Reminders/reminderDates';
import { calendarService } from '../services/api';
import { cached } from '../services/offline/phone';
import { isSessionClosedError, tokenStore } from '../services/tokenStore';
import type { Reminder } from '../types';
import { useBackOnline } from './usePhone';
import { useReminderActions, useReminderChanges, type Change } from './useReminderActions';

type Items = ReadonlyMap<string, Reminder>;
const NONE: Items = new Map();

/** Los recordatorios pendientes de la nota abierta. `null`: no hay ninguna, o aún no existe. */
export function useNoteReminders(noteId: string | null) {
  const [list, setList] = useState<{ noteId: string | null; items: Items }>({
    noteId: null,
    items: NONE,
  });
  const [failed, setFailed] = useState(false);
  const wanted = useRef(noteId);
  wanted.current = noteId;
  const request = useRef(0);
  // Una lista pedida antes de un cambio hecho aquí ya no vale.
  const changes = useRef(0);

  const load = useCallback(async (): Promise<void> => {
    const mine = ++request.current;
    const id = wanted.current;
    setFailed(false);
    if (id === null) return;
    const epoch = tokenStore.epoch();
    const current = () => mine === request.current && epoch === tokenStore.epoch();
    const seen = changes.current;
    try {
      const reminders = await cached(
        'reminders',
        () => calendarService.getNoteReminders(id),
        (saved: { reminders: Reminder[] }) => saved.reminders.filter(one => one.noteId === id)
      );
      if (!current()) return;
      if (seen !== changes.current) return await load();
      setList({ noteId: id, items: new Map(reminders.map(one => [one.id, one])) });
    } catch (error) {
      if (current() && !isSessionClosedError(error)) setFailed(true);
    }
  }, []);
  useEffect(() => {
    void load();
    const back = () => {
      if (document.visibilityState === 'visible') void load();
    };
    document.addEventListener('visibilitychange', back);
    return () => {
      document.removeEventListener('visibilitychange', back);
      request.current += 1;
    };
  }, [load, noteId]);
  useBackOnline(load);

  const apply = useCallback(({ reminder, next, removedId }: Change) => {
    changes.current += 1;
    setList(old => {
      const items = new Map(old.items);
      if (removedId) items.delete(removedId);
      for (const one of [reminder, next]) {
        if (!one) continue;
        if (one.noteId === old.noteId && isPending(one)) items.set(one.id, one);
        else items.delete(one.id);
      }
      return { ...old, items };
    });
  }, []);
  useReminderChanges(apply);
  const actions = useReminderActions(load);

  const loaded = noteId !== null && list.noteId === noteId;
  const byId = loaded ? list.items : NONE;
  const reminders = useMemo(() => [...byId.values()].sort(byDate), [byId]);
  return { reminders, byId, loaded, failed, reload: load, ...actions };
}
export type NoteRemindersData = ReturnType<typeof useNoteReminders>;
