import { ScheduledTask, trackRuns } from './shutdown';

/**
 * El bucle de una cola con reservas (correo, avisos): vacía la cola al arrancar, cada `intervalMs`
 * y cuando alguien la despierta tras guardar algo que tiene que salir ya. Nunca corre dos veces a
 * la vez, y si la despiertan a medias da otra vuelta al terminar.
 */
export function createQueue(name: string, onError: () => void) {
  const wakes = new Set<() => void>();
  return {
    wake(): void {
      for (const wake of wakes) {
        wake();
      }
    },
    start({
      intervalMs,
      run,
    }: {
      intervalMs: number;
      run: () => Promise<boolean>;
    }): ScheduledTask & { wake(): void } {
      const runs = trackRuns();
      let busy = false,
        stopped = false,
        requested = false;
      let immediate: NodeJS.Immediate | undefined;
      const tick = async () => {
        if (busy || stopped) {
          return;
        }
        busy = true;
        try {
          do {
            requested = false;
            while (!stopped && (await run())) {
              /* reserva la siguiente solo al terminar */
            }
          } while (requested && !stopped);
        } catch {
          onError();
        } finally {
          busy = false;
        }
      };
      const wake = () => {
        if (stopped) {
          return;
        }
        requested = true;
        if (busy || immediate) {
          return;
        }
        immediate = setImmediate(() => {
          immediate = undefined;
          void runs.run(tick);
        });
      };
      const timer = setInterval(() => {
        if (busy) {
          requested = true;
        } else {
          void runs.run(tick);
        }
      }, intervalMs);
      wakes.add(wake);
      wake();
      return {
        name,
        wake,
        inFlight: runs.inFlight,
        stop: () => {
          stopped = true;
          clearInterval(timer);
          if (immediate) {
            clearImmediate(immediate);
          }
          wakes.delete(wake);
        },
      };
    },
  };
}
