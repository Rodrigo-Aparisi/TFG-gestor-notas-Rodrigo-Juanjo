import { useCallback, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';

export type RemindersView = 'list' | 'week';
const KEY = 'remindersView';

const saved = (): RemindersView => {
  try {
    return localStorage.getItem(KEY) === 'week' ? 'week' : 'list';
  } catch {
    return 'list';
  }
};
export const asksForWeek = (search: string) => new URLSearchParams(search).get('view') === 'semana';

/** Lista o semana. Cada aparato recuerda la suya; "Semana" del menú (`?view=semana`) no la cambia. */
export function useRemindersView(): [RemindersView, (view: RemindersView) => void] {
  const { pathname, search, state } = useLocation();
  const navigate = useNavigate();
  const [view, setView] = useState(saved);
  const choose = useCallback(
    (next: RemindersView) => {
      setView(next);
      try {
        localStorage.setItem(KEY, next);
      } catch {
        /* La vista elegida sigue activa en esta página. */
      }
      const params = new URLSearchParams(search);
      if (!params.has('view')) return;
      params.delete('view');
      navigate({ pathname, search: params.toString() }, { replace: true, state: state as unknown });
    },
    [navigate, pathname, search, state]
  );
  return [asksForWeek(search) ? 'week' : view, choose];
}
