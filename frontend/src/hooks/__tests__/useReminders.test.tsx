import { act, render, renderHook, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import toast, { Toaster } from 'react-hot-toast';
import { calendarService } from '../../services/api';
import { push } from '../../services/push';
import { tokenStore } from '../../services/tokenStore';
import type { Reminder, ReminderInput } from '../../types';
import { useReminders } from '../useReminders';

vi.mock('../../services/api', () => ({
  calendarService: {
    getPending: vi.fn(),
    getDone: vi.fn(),
    getReminders: vi.fn(),
    searchReminders: vi.fn(),
    createReminder: vi.fn(),
    updateReminder: vi.fn(),
    updateReminderStatus: vi.fn(),
    snoozeReminder: vi.fn(),
    setStep: vi.fn(),
    getReminder: vi.fn(),
    deleteReminder: vi.fn(),
  },
}));
const api = vi.mocked(calendarService);

const reminder = (id: string, more: Partial<Reminder> = {}): Reminder => ({
  id,
  title: id,
  description: null,
  dateTime: new Date(2030, 0, 10, 9),
  hasTime: true,
  sendEmail: true,
  sendPush: false,
  snoozedUntil: null,
  statusId: 1,
  noticeBefore: 60,
  folderId: null,
  noteId: null,
  note: null,
  steps: [],
  seriesId: null,
  repeat: null,
  createdAt: new Date(2029, 0, 1),
  updatedAt: new Date(2029, 0, 1),
  ...more,
});
const wanted = { search: '', today: '2030-01-10' };
const start = async (props: Partial<Parameters<typeof useReminders>[0]> = {}) => {
  render(<Toaster />);
  const view = renderHook(now => useReminders(now), { initialProps: { ...wanted, ...props } });
  await waitFor(() => expect(view.result.current.loaded).toBe(true));
  return view;
};
const ids = (view: Awaited<ReturnType<typeof start>>) =>
  view.result.current.reminders.map(({ id }) => id).sort();

beforeEach(() => {
  vi.resetAllMocks();
  toast.remove();
  api.getPending.mockResolvedValue({ reminders: [reminder('a'), reminder('b')], more: false });
  api.getDone.mockResolvedValue({ reminders: [], next: null });
  api.getReminders.mockResolvedValue([]);
  api.searchReminders.mockResolvedValue([]);
});

it('pide los pendientes y, solo cuando hacen falta, la semana, la búsqueda y los completados', async () => {
  const view = await start();
  expect(ids(view)).toEqual(['a', 'b']);
  expect(api.getDone).not.toHaveBeenCalled();
  expect(api.getReminders).not.toHaveBeenCalled();

  api.getReminders.mockResolvedValue([reminder('semana', { statusId: 2 })]);
  view.rerender({ ...wanted, from: '2030-01-07', to: '2030-01-13' });
  await waitFor(() => expect(ids(view)).toContain('semana'));
  expect(api.getReminders).toHaveBeenCalledWith({
    startDate: new Date(2030, 0, 7),
    endDate: new Date(2030, 0, 14),
  });

  api.searchReminders.mockResolvedValue([reminder('hallado', { statusId: 2 })]);
  view.rerender({ ...wanted, search: ' dentista ' });
  await waitFor(() => expect(ids(view)).toEqual(['a', 'b', 'hallado']));
  expect(api.searchReminders).toHaveBeenCalledWith('dentista');
});

it('trae los completados por páginas, siguiendo el cursor', async () => {
  api.getDone.mockImplementation(async cursor =>
    cursor
      ? { reminders: [reminder('h2', { statusId: 2 })], next: null }
      : { reminders: [reminder('h1', { statusId: 2 })], next: 'c1' }
  );
  const view = await start();
  act(() => view.result.current.done.show());
  await waitFor(() => expect(ids(view)).toContain('h1'));
  expect(view.result.current.done.more).toBe(true);
  act(() => view.result.current.done.loadMore());
  await waitFor(() => expect(ids(view)).toEqual(['a', 'b', 'h1', 'h2']));
  expect(view.result.current.done.more).toBe(false);
});

it('al completar pone la siguiente y Deshacer deja la lista como estaba', async () => {
  const view = await start();
  const done = reminder('a', { statusId: 2 });
  api.updateReminderStatus.mockResolvedValueOnce({ reminder: done, next: reminder('a2') });
  await act(() => view.result.current.toggle(reminder('a')));
  expect(ids(view)).toEqual(['a', 'a2', 'b']);
  expect(view.result.current.byId.get('a')?.statusId).toBe(2);

  api.updateReminderStatus.mockResolvedValueOnce({ reminder: reminder('a'), removedId: 'a2' });
  await userEvent.click(await screen.findByRole('button', { name: 'Deshacer' }));
  await waitFor(() => expect(ids(view)).toEqual(['a', 'b']));
  expect(api.updateReminderStatus).toHaveBeenLastCalledWith('a', 1);
  expect(view.result.current.byId.get('a')?.statusId).toBe(1);
});

it('dos pulsaciones seguidas completan una sola vez', async () => {
  const view = await start();
  let answer!: (change: { reminder: Reminder }) => void;
  api.updateReminderStatus.mockReturnValue(new Promise(resolve => (answer = resolve)));
  act(() => {
    void view.result.current.toggle(reminder('a'));
    void view.result.current.toggle(reminder('a'));
  });
  expect(view.result.current.busy.has('a')).toBe(true);
  await act(async () => answer({ reminder: reminder('a', { statusId: 2 }) }));
  expect(api.updateReminderStatus).toHaveBeenCalledTimes(1);
  expect(view.result.current.busy.size).toBe(0);
});

it('una lista pedida antes de un cambio no lo borra', async () => {
  const view = await start();
  let old!: (list: { reminders: Reminder[]; more: boolean }) => void;
  api.getPending.mockReturnValueOnce(new Promise(resolve => (old = resolve)));
  api.getPending.mockResolvedValue({ reminders: [reminder('b'), reminder('nuevo')], more: false });
  act(() => void view.result.current.reload());
  api.createReminder.mockResolvedValue(reminder('nuevo'));
  await act(
    async () => void (await view.result.current.create({ title: 'nuevo' } as ReminderInput))
  );
  await act(async () => old({ reminders: [reminder('b')], more: false }));
  await waitFor(() => expect(ids(view)).toEqual(['b', 'nuevo']));
});

it('si completar falla lo dice y vuelve a pedir la lista', async () => {
  const view = await start();
  api.updateReminderStatus.mockRejectedValue({});
  await act(() => view.result.current.toggle(reminder('a')));
  expect(await screen.findByText('No se pudo cambiar el recordatorio')).toBeInTheDocument();
  await waitFor(() => expect(api.getPending).toHaveBeenCalledTimes(2));
});

it('borrar uno suelto se deshace creándolo otra vez, sin la nota si está en la papelera', async () => {
  const view = await start();
  const gone = reminder('a', {
    noteId: 'n1',
    note: { id: 'n1', title: 'x', content: '', isDeleted: true },
    steps: [{ id: 's', text: 'uno', done: true }],
  });
  api.deleteReminder.mockResolvedValue({ emailSent: false });
  await act(() => view.result.current.remove(gone));
  expect(ids(view)).toEqual(['b']);
  api.createReminder.mockResolvedValue(reminder('otra-a'));
  await userEvent.click(await screen.findByRole('button', { name: 'Deshacer' }));
  await waitFor(() => expect(ids(view)).toEqual(['b', 'otra-a']));
  expect(api.createReminder).toHaveBeenCalledWith(
    expect.objectContaining({ title: 'a', noteId: null, noticeBefore: 60, steps: gone.steps })
  );
});

it('saltar una vez de una serie pone la siguiente y no ofrece Deshacer', async () => {
  const view = await start();
  api.deleteReminder.mockResolvedValue({ next: reminder('a2'), emailSent: false });
  await act(() => view.result.current.remove(reminder('a'), 'one'));
  expect(api.deleteReminder).toHaveBeenCalledWith('a', 'one');
  expect(ids(view)).toEqual(['a2', 'b']);
  expect(await screen.findByText(/^Saltado\. El siguiente: /)).toBeInTheDocument();
});

it('un cambio que espera su turno no se envía si entretanto se cierra la sesión', async () => {
  const view = await start();
  let finish: (saved: Reminder) => void = () => {};
  api.setStep.mockReturnValueOnce(new Promise(resolve => (finish = resolve)));
  await act(async () => {
    const first = view.result.current.toggleStep(reminder('a'), 's1', true);
    const second = view.result.current.toggleStep(reminder('a'), 's2', true);
    tokenStore.clear();
    finish(reminder('a', { title: 'de la cuenta anterior' }));
    await Promise.all([first, second]);
  });
  expect(api.setStep).toHaveBeenCalledTimes(1);
  expect(view.result.current.byId.get('a')?.title).toBe('a');
  expect(screen.queryByRole('status')).toBeNull();
});

it('sin conexión conserva lo que ya se veía', async () => {
  const view = await start();
  api.getPending.mockRejectedValue({});
  await act(() => view.result.current.reload());
  expect(view.result.current.loadError).toBe('No se pudieron cargar los recordatorios');
  expect(ids(view)).toEqual(['a', 'b']);
});

it('posponer dice hasta cuándo, y deshacer lo deja como estaba', async () => {
  const view = await start();
  const before = new Date(2030, 0, 10, 9, 30);
  const until = new Date(2030, 0, 10, 18);
  api.snoozeReminder.mockImplementation(async (id, value) => reminder(id, { snoozedUntil: value }));

  await act(() => view.result.current.snooze(reminder('a', { snoozedUntil: before }), until));
  expect(view.result.current.byId.get('a')?.snoozedUntil).toEqual(until);
  expect(await screen.findByText(/^Te lo recuerdo: .*18:00$/)).toBeInTheDocument();

  await userEvent.click(screen.getByRole('button', { name: 'Deshacer' }));
  expect(api.snoozeReminder).toHaveBeenLastCalledWith('a', before);
  await waitFor(() => expect(view.result.current.byId.get('a')?.snoozedUntil).toEqual(before));
});

it('lo resuelto en un aviso vuelve a pedir la lista', async () => {
  const view = await start();
  api.getPending.mockResolvedValue({ reminders: [reminder('b')], more: false });
  act(() => push.remindersChanged());
  await waitFor(() => expect(ids(view)).toEqual(['b']));
});
