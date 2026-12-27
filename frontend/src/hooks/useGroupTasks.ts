import { useCallback, useEffect, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { tasksService, type GroupTask } from '../services/tasks';
import { isSessionClosedError, tokenStore } from '../services/tokenStore';
import { getErrorStatus, getFriendlyErrorMessage } from '../utils/errorMessages';
import { useBackOnline } from './usePhone';

export interface ShownTask extends GroupTask {
  /** No cambia mientras se mira, aunque la tarea cambie de línea. */
  key: number;
  done: boolean;
  /** Si está hecha según el servidor. */
  saved: boolean;
}

const samePlace = (a: GroupTask, b: GroupTask) =>
  a.groupNoteId === b.groupNoteId && a.text === b.text && a.due === b.due;

/**
 * Las tareas de los grupos que tiene quien mira. Las que marca aquí se quedan, tachadas.
 * Si no se pueden leer no sale ninguna y no se avisa: son un añadido a la nota del día.
 */
export function useGroupTasks() {
  const [tasks, setTasks] = useState<ShownTask[]>([]);
  const latest = useRef<ShownTask[]>([]);
  const request = useRef(0);
  // Una lista pedida antes de marcar algo aquí ya no vale.
  const changes = useRef(0);
  const keys = useRef(0);
  // De una en una: cada marca necesita la versión que deja la anterior.
  const queue = useRef(Promise.resolve());

  const put = useCallback((next: ShownTask[]) => {
    latest.current = next;
    setTasks(next);
  }, []);

  const load = useCallback(async (): Promise<void> => {
    const mine = ++request.current;
    const epoch = tokenStore.epoch();
    // Se pide sin ninguna marca a medias, tampoco las hechas mientras se esperaba.
    let seen: number;
    do {
      seen = changes.current;
      await queue.current;
    } while (seen !== changes.current);
    try {
      const fresh = await tasksService.mine();
      if (mine !== request.current || epoch !== tokenStore.epoch()) return;
      if (seen !== changes.current) return await load();
      const old = [...latest.current];
      const now = fresh.map(task => {
        const at = old.findIndex(one => samePlace(one, task));
        const [before] = at < 0 ? [] : old.splice(at, 1);
        return { ...task, key: before?.key ?? ++keys.current, done: false, saved: false };
      });
      put([...old.filter(one => one.saved), ...now]);
    } catch {
      // Se queda lo que hubiera.
    }
  }, [put]);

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
  }, [load]);
  useBackOnline(load);

  const toggle = useCallback(
    (key: number) => {
      const done = !latest.current.find(one => one.key === key)?.done;
      const epoch = tokenStore.epoch();
      changes.current += 1;
      put(latest.current.map(one => (one.key === key ? { ...one, done } : one)));

      queue.current = queue.current.then(async () => {
        const task = latest.current.find(one => one.key === key);
        if (!task || task.saved === done || epoch !== tokenStore.epoch()) return;
        try {
          const { version, line, current } = await tasksService.check(task, done);
          put(
            latest.current.map(one => {
              if (one.key === key) return { ...one, version, line, saved: done };
              // Si solo ha cambiado esta marca, las demás de esa nota siguen en su línea.
              return current && one.groupNoteId === task.groupNoteId && one.version === task.version
                ? { ...one, version }
                : one;
            })
          );
          if (!current) void load();
        } catch (error) {
          // Una ya hecha no vuelve en la lista: si en su nota ya no está, aquí tampoco.
          const gone = task.saved && [404, 409].includes(getErrorStatus(error) ?? 0);
          put(
            latest.current
              .filter(one => !gone || one.key !== key)
              .map(one => (one.key === key ? { ...one, done: one.saved } : one))
          );
          if (isSessionClosedError(error)) return;
          toast.error(getFriendlyErrorMessage(error, 'No se pudo marcar la tarea'));
          void load();
        }
      });
    },
    [load, put]
  );

  return { tasks, toggle };
}
