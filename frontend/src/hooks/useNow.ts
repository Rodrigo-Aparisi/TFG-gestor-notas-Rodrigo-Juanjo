import { useEffect, useState } from 'react';

const MINUTE = 60_000;

/** La hora, al minuto. Se pone al día también al volver a la pestaña. */
export function useNow(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    let timer: number;
    const tick = () => {
      window.clearTimeout(timer);
      setNow(new Date());
      timer = window.setTimeout(tick, MINUTE - (Date.now() % MINUTE) + 50);
    };
    timer = window.setTimeout(tick, MINUTE - (Date.now() % MINUTE) + 50);
    const back = () => {
      if (document.visibilityState === 'visible') tick();
    };
    document.addEventListener('visibilitychange', back);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', back);
    };
  }, []);
  return now;
}
