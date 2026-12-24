import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import toast, { Toaster } from 'react-hot-toast';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { calendarService } from '../../../services/api';
import { push } from '../../../services/push';
import type { Reminder } from '../../../types';
import { PushNotices } from '../PushNotices';

vi.mock('../../../services/api', () => ({ calendarService: { getPending: vi.fn() } }));
vi.mock('../../../services/push', () => ({
  push: { activate: vi.fn(), remindersChanged: vi.fn() },
}));
vi.mock('../../../contexts/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'ana' }, loading: false }),
}));
const api = vi.mocked(calendarService);

const notification = (id: string, token?: string) => ({
  tag: id,
  data: { token },
  close: vi.fn(),
});
let shown: ReturnType<typeof notification>[];
let answer: { sent: number; waiting: number };
const container = new EventTarget();
const say = (data: unknown) =>
  act(() => void container.dispatchEvent(new MessageEvent('message', { data })));

const Where = () => <p data-testid="where">{useLocation().pathname}</p>;
const start = () =>
  render(
    <MemoryRouter>
      <PushNotices />
      <Where />
      <Toaster />
    </MemoryRouter>
  );

beforeEach(() => {
  toast.remove();
  shown = [];
  answer = { sent: 0, waiting: 0 };
  api.getPending.mockResolvedValue({ reminders: [], more: false });
  const active = {
    postMessage: (_: string, [port]: MessagePort[]) => port.postMessage(answer),
  };
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true,
    value: Object.assign(container, {
      getRegistration: async () => ({ active, getNotifications: async () => shown }),
    }),
  });
});
afterEach(() => {
  cleanup();
  Reflect.deleteProperty(navigator, 'serviceWorker');
});

it('retira lo resuelto o movido en otro sitio y deja lo que sigue pendiente', async () => {
  const reminder = (id: string, snoozedUntil: Date | null) =>
    ({
      id,
      dateTime: new Date(2020, 0, 1, 9),
      hasTime: true,
      noticeBefore: 0,
      snoozedUntil,
    }) as Reminder;
  const [done, late, moved, waiting, other] = (shown = [
    notification('recordatorio-hecho', 't'),
    notification('recordatorio-atrasado', 't'),
    notification('recordatorio-pospuesto', 't'),
    notification('recordatorio-por-subir'),
    notification('resumen'),
  ]);
  api.getPending.mockResolvedValue({
    reminders: [reminder('atrasado', null), reminder('pospuesto', new Date(2999, 0, 1))],
    more: false,
  });
  start();

  await waitFor(() => expect(moved.close).toHaveBeenCalled());
  expect(done.close).toHaveBeenCalled();
  for (const kept of [late, waiting, other]) expect(kept.close).not.toHaveBeenCalled();
});

it('si no han llegado todos los pendientes o no hay conexión, no retira nada', async () => {
  shown = [notification('recordatorio-a', 't')];
  api.getPending.mockResolvedValueOnce({ reminders: [], more: true });
  start();
  await waitFor(() => expect(api.getPending).toHaveBeenCalledTimes(1));
  api.getPending.mockRejectedValueOnce(new Error('sin red'));
  act(() => void window.dispatchEvent(new Event('online')));
  await waitFor(() => expect(api.getPending).toHaveBeenCalledTimes(2));
  await act(async () => {});
  expect(shown[0].close).not.toHaveBeenCalled();
  expect(push.activate).toHaveBeenCalledTimes(2);
});

it('dice lo que se pulsó sin conexión y ya ha subido', async () => {
  answer = { sent: 1, waiting: 0 };
  start();
  expect(await screen.findByText('1 cambio subido. Todo al día')).toBeInTheDocument();
});

it('tocar un aviso cambia de pantalla, pero solo dentro de la app', () => {
  start();
  say({ type: 'open', url: '//otro.test/x' });
  expect(screen.getByTestId('where')).toHaveTextContent(/^\/$/);
  say({ type: 'open', url: '/reminder/7' });
  expect(screen.getByTestId('where')).toHaveTextContent('/reminder/7');
  say({ type: 'reminders-changed' });
  expect(push.remindersChanged).toHaveBeenCalledTimes(1);
});
