/** La página de recordatorios con su editor: solo la API es de mentira. */
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import toast, { Toaster } from 'react-hot-toast';
import { type InitialEntry, MemoryRouter, useLocation, useNavigate } from 'react-router-dom';
import Reminders from '../Reminders';
import { CancelConfirmOnNavigation, ConfirmHost } from '../../components/ConfirmHost';
import type { RepeatRule } from '../../components/Reminders/repeat';
import { FoldersProvider } from '../../contexts/FoldersContext';
import { calendarService, noteService } from '../../services/api';
import { push } from '../../services/push';
import type { PushDevice, Reminder } from '../../types';

vi.mock('../../services/api', () => ({
  noteService: { getGroups: vi.fn(), getNotes: vi.fn() },
  calendarService: {
    getPending: vi.fn(),
    getDone: vi.fn(),
    getReminders: vi.fn(),
    getReminder: vi.fn(),
    searchReminders: vi.fn(),
    createReminder: vi.fn(),
    updateReminder: vi.fn(),
    batchReminders: vi.fn(),
    updateReminderStatus: vi.fn(),
    setStep: vi.fn(),
    deleteReminder: vi.fn(),
  },
}));
const api = vi.mocked(calendarService);

// Miércoles, 9 de enero de 2030, a las diez.
const NOW = new Date(2030, 0, 9, 10);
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
const daily: RepeatRule = { freq: 'daily', every: 1, days: null, until: null, anchorDay: 9 };

let here: ReturnType<typeof useLocation>;
let go: ReturnType<typeof useNavigate>;
const Here = () => {
  here = useLocation();
  go = useNavigate();
  return null;
};
const show = async (
  path = '/reminders',
  before: InitialEntry[] = [],
  at: number = before.length
) => {
  render(
    <MemoryRouter initialEntries={[...before, path]} initialIndex={at}>
      <CancelConfirmOnNavigation />
      <FoldersProvider account="u">
        <Reminders />
      </FoldersProvider>
      <Here />
      <ConfirmHost />
      {/* Sin espera: un aviso cerrado al final de una prueba quitaría el de la siguiente. */}
      <Toaster toastOptions={{ removeDelay: 1 }} />
    </MemoryRouter>
  );
  await waitFor(() =>
    expect(screen.queryByRole('status', { name: 'Carga de recordatorios' })).toBeNull()
  );
};
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const editor = (name: string | RegExp = 'Nuevo recordatorio') =>
  screen.findByRole('dialog', { name });
const section = (name: string) => within(screen.getByRole('region', { name }));

beforeEach(() => {
  vi.resetAllMocks();
  localStorage.clear();
  vi.useFakeTimers({ toFake: ['Date'], now: NOW });
  vi.mocked(noteService.getGroups).mockResolvedValue({ groups: [] });
  api.getPending.mockResolvedValue({ reminders: [], more: false });
  api.getDone.mockResolvedValue({ reminders: [], next: null });
  api.getReminders.mockResolvedValue([]);
  api.searchReminders.mockResolvedValue([]);
});
afterEach(() => {
  toast.remove();
  vi.useRealTimers();
});

it('reparte los pendientes por secciones y deja fuera lo completado', async () => {
  api.getPending.mockResolvedValue({
    reminders: [
      reminder('Vencido', { dateTime: new Date(2030, 0, 8, 9) }),
      reminder('Comer', { dateTime: new Date(2030, 0, 9, 14) }),
      reminder('Dentista'),
      reminder('Cena', { dateTime: new Date(2030, 0, 12, 21) }),
      reminder('Viaje', { dateTime: new Date(2030, 1, 20, 9) }),
    ],
    more: false,
  });
  await show();
  for (const [name, title] of [
    ['Atrasados', 'Vencido'],
    ['Hoy', 'Comer'],
    ['Mañana', 'Dentista'],
    ['Esta semana', 'Cena'],
    ['Más adelante', 'Viaje'],
  ])
    expect(section(name).getAllByRole('checkbox')).toEqual([
      section(name).getByRole('checkbox', { name: `Completar: ${title}` }),
    ]);
  expect(screen.queryByRole('region', { name: 'Completados' })).toBeNull();
});

describe('crear rápido', () => {
  it('Intro lo guarda de todo el día, sin correo, y deja el campo listo', async () => {
    api.createReminder.mockImplementation(async input =>
      reminder('n', { title: input.title, dateTime: input.dateTime, hasTime: false })
    );
    await show();
    const field = screen.getByRole('textbox', { name: 'Nuevo recordatorio' });
    await userEvent.type(field, '  Comprar pan {Enter}');
    expect(api.createReminder).toHaveBeenCalledWith({
      title: 'Comprar pan',
      dateTime: new Date(2030, 0, 9, 12),
      hasTime: false,
      sendEmail: false,
      sendPush: false,
    });
    expect(
      await section('Hoy').findByRole('checkbox', { name: 'Completar: Comprar pan' })
    ).toBeVisible();
    expect(field).toHaveValue('');
    expect(field).toHaveFocus();
  });

  it('con avisos activados suena a las 9 y llega el correo; el de hoy ya ha pasado', async () => {
    const devices = [{ id: 'd' }] as PushDevice[];
    vi.spyOn(push, 'state').mockReturnValue(
      Object.freeze({
        status: 'on',
        device: 'd',
        account: { publicKey: 'k', settings: null, devices },
      })
    );
    api.createReminder.mockResolvedValue(reminder('n'));
    await show('/reminders?date=2030-01-11');
    await userEvent.type(
      screen.getByRole('textbox', { name: 'Nuevo recordatorio' }),
      'Comprar pan{Enter}'
    );
    expect(api.createReminder.mock.calls[0][0]).toMatchObject({
      dateTime: new Date(2030, 0, 11, 12),
      sendEmail: true,
      sendPush: true,
      noticeBefore: 0,
    });
  });

  it('si falla, lo escrito sigue ahí', async () => {
    api.createReminder.mockRejectedValue({});
    await show();
    const field = screen.getByRole('textbox', { name: 'Nuevo recordatorio' });
    await userEvent.type(field, 'Comprar pan{Enter}');
    expect(await screen.findByText('No se pudo crear el recordatorio')).toBeInTheDocument();
    expect(field).toHaveValue('Comprar pan');
  });

  it('«Más opciones» lleva al editor lo escrito, y cancelar no lo pierde', async () => {
    await show();
    const field = screen.getByRole('textbox', { name: 'Nuevo recordatorio' });
    await userEvent.type(field, 'Comprar pan');
    await userEvent.click(button('Más opciones'));
    await editor();
    expect(screen.getByLabelText('Título del recordatorio')).toHaveValue('Comprar pan');
    // Lo traído del campo rápido no cuenta como cambio: cierra sin preguntar.
    await userEvent.click(button('Cerrar'));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(field).toHaveValue('Comprar pan');
  });

  describe('con la fecha escrita', () => {
    const write = (text: string) =>
      userEvent.type(screen.getByRole('textbox', { name: 'Nuevo recordatorio' }), text);
    const created = () => api.createReminder.mock.calls[0][0];

    it('enseña el día y la hora, y guarda sin esas palabras', async () => {
      api.createReminder.mockResolvedValue(reminder('n'));
      const devices = [{ id: 'd' }] as PushDevice[];
      vi.spyOn(push, 'state').mockReturnValue(
        Object.freeze({
          status: 'on',
          device: 'd',
          account: { publicKey: 'k', settings: null, devices },
        })
      );
      await show();
      const heard = screen.getByRole('status', { name: 'Fecha entendida' });
      expect(heard).toBeEmptyDOMElement();
      await write('Llamar al taller mañana a las 9');
      expect(button('Día: Mañana, 09:00')).toBeVisible();
      expect(heard).toHaveTextContent('Mañana, 09:00');
      await write('{Enter}');
      expect(created()).toEqual({
        title: 'Llamar al taller',
        dateTime: new Date(2030, 0, 10, 9),
        hasTime: true,
        sendEmail: true,
        sendPush: true,
        noticeBefore: 0,
      });
      expect(await screen.findByText('Recordatorio creado: mañana, 09:00')).toBeInTheDocument();
      expect(button('Día: Hoy')).toBeVisible();
    });

    it('la x lo deja como texto, hasta que lo escrito diga otra cosa', async () => {
      api.createReminder.mockResolvedValue(reminder('n'));
      await show();
      await write('Leer Mañana');
      await userEvent.click(button('Dejar la fecha como texto'));
      expect(button('Día: Hoy')).toBeVisible();
      expect(screen.getByRole('status', { name: 'Fecha entendida' })).toBeEmptyDOMElement();
      expect(screen.getByRole('textbox', { name: 'Nuevo recordatorio' })).toHaveFocus();
      await write(' de Ana');
      expect(button('Día: Hoy')).toBeVisible();
      await write(' a las 9');
      expect(button('Día: Mañana, 09:00')).toBeVisible();
      await userEvent.click(button('Dejar la fecha como texto'));
      await write('{Enter}');
      expect(created()).toMatchObject({
        title: 'Leer Mañana de Ana a las 9',
        dateTime: new Date(2030, 0, 9, 12),
        hasTime: false,
      });
    });

    it('la x sigue valiendo al pasar la medianoche', async () => {
      await show();
      await write('Leer Mañana');
      await userEvent.click(button('Dejar la fecha como texto'));
      vi.setSystemTime(new Date(2030, 0, 10, 0, 5));
      act(() => void document.dispatchEvent(new Event('visibilitychange')));
      expect(screen.queryByRole('button', { name: 'Dejar la fecha como texto' })).toBeNull();
    });

    it('enseña la hora que se va a guardar la noche en que se adelanta el reloj', async () => {
      await show('/reminders?date=2030-03-31');
      await write('Tren a las 02:30');
      expect(button('Día: dom 31 mar, 03:30')).toBeVisible();
    });

    it('borrar la fecha dejada como texto olvida la x', async () => {
      await show();
      await write('Ver mañana');
      await userEvent.click(button('Dejar la fecha como texto'));
      await userEvent.clear(screen.getByRole('textbox', { name: 'Nuevo recordatorio' }));
      await write('Llamar a Ana mañana');
      expect(button('Día: Mañana')).toBeVisible();
    });

    it('el día elegido a mano gana, y la hora escrita se queda', async () => {
      api.createReminder.mockResolvedValue(reminder('n'));
      await show();
      await write('Comer mañana a las 2');
      await userEvent.click(button('Día: Mañana, 14:00'));
      await userEvent.click(
        within(screen.getByRole('dialog', { name: 'Elegir día' })).getByRole('button', {
          name: /11 de enero/,
        })
      );
      await write('{Enter}');
      expect(created()).toMatchObject({
        title: 'Comer',
        dateTime: new Date(2030, 0, 11, 14),
        hasTime: true,
      });
    });

    it.each([
      ['sin día es hoy', '/reminders', 'Salir a las 5', new Date(2030, 0, 9, 17)],
      ['sin día y ya pasada es mañana', '/reminders', 'Salir a las 9', new Date(2030, 0, 10, 9)],
      [
        'sin día vale para el día que se está mirando',
        '/reminders?date=2030-01-11',
        'Salir a las 9',
        new Date(2030, 0, 11, 9),
      ],
    ])('una hora %s', async (_, path, text, dateTime) => {
      api.createReminder.mockResolvedValue(reminder('n'));
      await show(path);
      await write(`${text}{Enter}`);
      expect(created()).toMatchObject({ title: 'Salir', dateTime, hasTime: true });
    });

    it('«Más opciones» se lleva el título limpio, el día y la hora', async () => {
      await show();
      await write('Llamar al taller mañana a las 9');
      await userEvent.click(button('Más opciones'));
      await editor();
      expect(screen.getByLabelText('Título del recordatorio')).toHaveValue('Llamar al taller');
      expect(screen.getByRole('checkbox', { name: 'Todo el día' })).not.toBeChecked();
      expect(screen.getByRole('combobox', { name: 'Hora' })).toHaveValue('09');
      expect(
        within(await editor()).getByRole('button', { name: /^Fecha: .*10 de enero/ })
      ).toBeVisible();
    });
  });
});

describe('el editor', () => {
  const openRow = async (name: string) => {
    await userEvent.click(button(new RegExp(`^${name}`)));
    return editor(`Recordatorio: ${name}`);
  };

  it('sin título lo dice, no envía nada y vuelve al título', async () => {
    await show('/reminders?reminder=nuevo');
    await editor();
    await userEvent.click(within(await editor()).getByRole('button', { name: 'Guardar' }));
    const title = screen.getByLabelText('Título del recordatorio');
    expect(title).toBeInvalid();
    expect(title).toHaveFocus();
    expect(api.createReminder).not.toHaveBeenCalled();
  });

  it('guarda solo lo que cambia, se cierra y devuelve el foco a la fila', async () => {
    api.getPending.mockResolvedValue({ reminders: [reminder('Dentista')], more: false });
    api.updateReminder.mockResolvedValue({
      reminder: reminder('Dentista', { description: 'Calle Mayor' }),
    });
    await show();
    const dialog = await openRow('Dentista');
    expect(here.search).toBe('?reminder=Dentista');
    await userEvent.type(screen.getByLabelText('Detalles'), 'Calle Mayor');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(api.updateReminder).toHaveBeenCalledWith(
      'Dentista',
      { description: 'Calle Mayor' },
      undefined
    );
    expect(here.search).toBe('');
    await waitFor(() => expect(button(/^Dentista/)).toHaveFocus());
    expect(screen.getByText('Calle Mayor')).toBeVisible();
  });

  it('si guardar falla, sigue abierto con lo escrito', async () => {
    api.getPending.mockResolvedValue({ reminders: [reminder('Dentista')], more: false });
    api.updateReminder.mockRejectedValue({});
    await show();
    const dialog = await openRow('Dentista');
    await userEvent.type(screen.getByLabelText('Detalles'), 'Calle Mayor');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Guardar' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('No se pudo guardar');
    expect(screen.getByLabelText('Detalles')).toHaveValue('Calle Mayor');
    expect(within(dialog).getByRole('button', { name: 'Guardar' })).toBeEnabled();
  });

  it('«atrás» con cambios pregunta: seguir lo conserva y descartar lo cierra', async () => {
    api.getPending.mockResolvedValue({ reminders: [reminder('Dentista')], more: false });
    await show();
    await openRow('Dentista');
    await userEvent.type(screen.getByLabelText('Detalles'), 'Calle Mayor');
    act(() => go(-1));
    let question = await screen.findByRole('dialog', { name: 'Descartar cambios' });
    await userEvent.click(within(question).getByRole('button', { name: 'Cancelar' }));
    await waitFor(() => expect(question).not.toBeInTheDocument());
    expect(screen.getByLabelText('Detalles')).toHaveValue('Calle Mayor');
    expect(here.search).toBe('?reminder=Dentista');

    act(() => go(-1));
    question = await screen.findByRole('dialog', { name: 'Descartar cambios' });
    await userEvent.click(within(question).getByRole('button', { name: 'Descartar' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(here.pathname + here.search).toBe('/reminders');
    expect(api.updateReminder).not.toHaveBeenCalled();
  });

  it('desde un enlace, cerrar se queda en Recordatorios', async () => {
    api.getPending.mockResolvedValue({ reminders: [reminder('Dentista')], more: false });
    await show('/reminders?reminder=Dentista', ['/notes']);
    await editor('Recordatorio: Dentista');
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(here.pathname + here.search).toBe('/reminders');
  });

  it('desde un enlace, «atrás» con cambios también pregunta antes de salir', async () => {
    api.getPending.mockResolvedValue({ reminders: [reminder('Dentista')], more: false });
    await show('/reminders?reminder=Dentista', ['/notes']);
    await editor('Recordatorio: Dentista');
    await userEvent.type(screen.getByLabelText('Detalles'), 'Calle Mayor');
    act(() => go(-1));
    expect(await screen.findByRole('dialog', { name: 'Descartar cambios' })).toBeInTheDocument();
    expect(here.pathname + here.search).toBe('/reminders?reminder=Dentista');
    expect(screen.getByLabelText('Detalles')).toHaveValue('Calle Mayor');
  });

  it('al volver a uno abierto, «adelante» ya no puede llevarse lo escrito', async () => {
    api.getPending.mockResolvedValue({ reminders: [reminder('Dentista')], more: false });
    const opened = {
      pathname: '/reminders',
      search: '?reminder=Dentista',
      state: { openedReminder: true },
    };
    // Se abrió, se siguió el enlace a su nota y se ha vuelto con «atrás».
    await show('/notes', ['/reminders', opened], 1);
    await editor('Recordatorio: Dentista');
    await waitFor(() => expect(here.key).not.toBe('default'));
    await userEvent.type(screen.getByLabelText('Detalles'), 'Calle Mayor');
    act(() => go(1));
    expect(here.pathname + here.search).toBe('/reminders?reminder=Dentista');
    expect(screen.getByLabelText('Detalles')).toHaveValue('Calle Mayor');

    act(() => go(-1));
    expect(await screen.findByRole('dialog', { name: 'Descartar cambios' })).toBeInTheDocument();
  });

  it('uno completado, que no está en la lista, se pide y sigue abierto al recargar', async () => {
    api.getReminder.mockResolvedValue(reminder('Hecho', { statusId: 2 }));
    await show('/reminders?reminder=Hecho');
    await editor('Recordatorio: Hecho');
    expect(api.getReminder).toHaveBeenCalledWith('Hecho');
    expect(here.search).toBe('?reminder=Hecho');
  });

  it('un enlace a uno que ya no existe se limpia solo', async () => {
    api.getReminder.mockRejectedValue({ response: { status: 404 } });
    await show('/reminders?reminder=perdido');
    await waitFor(() => expect(here.search).toBe(''));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('si el aparato está en otra zona dice que la hora es la de Madrid', async () => {
    api.getPending.mockResolvedValue({ reminders: [reminder('Dentista')], more: false });
    await show();
    const dialog = await openRow('Dentista');
    expect(within(dialog).queryByText('Hora de Madrid')).toBeNull();
    const hours = vi.spyOn(Date.prototype, 'getHours').mockReturnValue(3);
    await userEvent.type(screen.getByLabelText('Detalles'), 'x');
    expect(within(dialog).getByText('Hora de Madrid')).toBeInTheDocument();
    hours.mockRestore();
  });

  it('mientras guarda no se puede seguir escribiendo', async () => {
    api.getPending.mockResolvedValue({ reminders: [reminder('Dentista')], more: false });
    let finish: (change: { reminder: Reminder }) => void = () => {};
    api.updateReminder.mockReturnValue(new Promise(resolve => (finish = resolve)));
    await show();
    const dialog = await openRow('Dentista');
    const details = screen.getByLabelText('Detalles');
    await userEvent.type(details, 'Calle Mayor');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Guardar' }));
    await userEvent.type(details, ' 3');
    await userEvent.click(within(dialog).getByRole('checkbox', { name: 'Completar: Dentista' }));
    expect(details).toHaveValue('Calle Mayor');
    expect(api.updateReminderStatus).not.toHaveBeenCalled();
    await act(async () =>
      finish({ reminder: reminder('Dentista', { description: 'Calle Mayor' }) })
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('si la serie ya ha avanzado lo explica y conserva lo demás que se ha escrito', async () => {
    const old = reminder('Pastilla', { repeat: daily, seriesId: 's' });
    api.getPending.mockResolvedValue({ reminders: [old], more: false });
    api.updateReminder.mockRejectedValue({
      response: { status: 409, data: { error: { code: 'REMINDER_NOT_CURRENT' } } },
    });
    api.getReminder.mockResolvedValue({ ...old, repeat: null });
    await show();
    const dialog = await openRow('Pastilla');
    await userEvent.type(screen.getByLabelText('Detalles'), 'Con agua');
    await userEvent.selectOptions(within(dialog).getByLabelText('Repetir'), 'weekly');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Guardar' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('La serie ya ha pasado');
    expect(within(dialog).queryByLabelText('Repetir')).toBeNull();
    expect(screen.getByLabelText('Detalles')).toHaveValue('Con agua');

    api.updateReminder.mockResolvedValue({ reminder: { ...old, repeat: null } });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(api.updateReminder).toHaveBeenLastCalledWith(
      'Pastilla',
      { description: 'Con agua' },
      undefined
    );
  });

  it('completar desde dentro guarda antes lo escrito', async () => {
    api.getPending.mockResolvedValue({ reminders: [reminder('Dentista')], more: false });
    const saved = reminder('Dentista', { description: 'Hecho ya' });
    api.updateReminder.mockResolvedValue({ reminder: saved });
    api.updateReminderStatus.mockResolvedValue({ reminder: { ...saved, statusId: 2 } });
    await show();
    const dialog = await openRow('Dentista');
    await userEvent.type(screen.getByLabelText('Detalles'), 'Hecho ya');
    await userEvent.click(within(dialog).getByRole('checkbox', { name: 'Completar: Dentista' }));
    await waitFor(() => expect(api.updateReminderStatus).toHaveBeenCalledWith('Dentista', 2));
    expect(api.updateReminder.mock.invocationCallOrder[0]).toBeLessThan(
      api.updateReminderStatus.mock.invocationCallOrder[0]
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('al borrar uno que se repite deja elegir solo esta vez o todas', async () => {
    api.getPending.mockResolvedValue({
      reminders: [reminder('Pastilla', { repeat: daily, seriesId: 's' })],
      more: false,
    });
    api.deleteReminder.mockResolvedValue({
      emailSent: false,
      next: reminder('Pastilla 2', { title: 'Pastilla', repeat: daily, seriesId: 's' }),
    });
    await show();
    const dialog = await openRow('Pastilla');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Borrar' }));
    await userEvent.click(screen.getByRole('menuitem', { name: 'Saltar solo esta vez' }));
    await waitFor(() => expect(api.deleteReminder).toHaveBeenCalledWith('Pastilla', 'one'));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('los pasos se escriben seguidos con Intro y se quitan con Retroceso', async () => {
    api.createReminder.mockResolvedValue(reminder('n'));
    await show('/reminders?reminder=nuevo');
    const dialog = await editor();
    await userEvent.type(screen.getByLabelText('Título del recordatorio'), 'Maleta');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Añadir un paso' }));
    await userEvent.keyboard('Ropa{Enter}Cargador{Enter}{Backspace}');
    expect(screen.getByLabelText('Paso 2')).toHaveFocus();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Subir Cargador' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(api.createReminder).toHaveBeenCalled());
    expect(api.createReminder.mock.calls[0][0].steps?.map(step => step.text)).toEqual([
      'Cargador',
      'Ropa',
    ]);
  });
});

it('recuperar uno borrado dice si su correo ya había salido', async () => {
  api.getPending.mockResolvedValue({ reminders: [reminder('Dentista')], more: false });
  api.deleteReminder.mockResolvedValue({ emailSent: true });
  api.createReminder.mockResolvedValue(reminder('otro', { title: 'Dentista' }));
  await show('/reminders?reminder=Dentista');
  const dialog = await editor('Recordatorio: Dentista');
  await userEvent.click(within(dialog).getByRole('button', { name: 'Borrar' }));
  await userEvent.click(await screen.findByRole('button', { name: 'Deshacer' }));
  await screen.findByRole('checkbox', { name: 'Completar: Dentista' });
  expect(api.createReminder.mock.calls[0][0]).toMatchObject({ restore: { emailSent: true } });
});

it('dos pasos marcados seguidos se envían de uno en uno', async () => {
  const steps = ['a', 'b'].map(id => ({ id, text: `Paso ${id}`, done: false }));
  const trip = reminder('Viaje', { steps });
  const finish: ((saved: Reminder) => void)[] = [];
  api.getPending.mockResolvedValue({ reminders: [trip], more: false });
  api.setStep.mockImplementation(() => new Promise(resolve => finish.push(resolve)));
  await show();
  await userEvent.click(button(/0 de 2$/));
  await userEvent.click(screen.getByRole('checkbox', { name: /Paso a/ }));
  await userEvent.click(screen.getByRole('checkbox', { name: /Paso b/ }));
  expect(api.setStep).toHaveBeenCalledTimes(1);
  await act(async () => finish[0]({ ...trip, steps: [{ ...steps[0], done: true }, steps[1]] }));
  expect(api.setStep).toHaveBeenLastCalledWith('Viaje', 'b', true);
  // Sin responderla, la cola de este recordatorio seguiría ocupada en la prueba siguiente.
  await act(async () => finish[1]({ ...trip, steps: steps.map(s => ({ ...s, done: true })) }));
});

it('guardar espera al paso que se está marcando y no lo desmarca', async () => {
  const steps = ['a', 'b'].map(id => ({ id, text: `Paso ${id}`, done: false }));
  const trip = reminder('Viaje', { steps });
  const marked = { ...trip, steps: [{ ...steps[0], done: true }, steps[1]] };
  let finish: (saved: Reminder) => void = () => {};
  api.getPending.mockResolvedValue({ reminders: [trip], more: false });
  api.setStep.mockImplementation(() => new Promise(resolve => (finish = resolve)));
  const saved = { ...marked, steps: [marked.steps[0], { ...steps[1], text: 'Paso b nuevo' }] };
  api.updateReminder.mockResolvedValue({ reminder: saved });
  await show();
  await userEvent.click(button(/0 de 2$/));
  await userEvent.click(screen.getByRole('checkbox', { name: /Paso a/ }));
  await userEvent.click(button(/^Viaje/));
  const dialog = await editor('Recordatorio: Viaje');
  await userEvent.type(within(dialog).getByRole('textbox', { name: 'Paso 2' }), ' nuevo');
  await userEvent.click(within(dialog).getByRole('button', { name: 'Guardar' }));
  expect(api.updateReminder).not.toHaveBeenCalled();
  await act(async () => finish(marked));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(api.updateReminder).toHaveBeenCalledExactlyOnceWith(
    'Viaje',
    { steps: saved.steps },
    undefined
  );
});

it('al completar con el teclado el foco pasa a la fila siguiente', async () => {
  const [a, b] = [reminder('Uno'), reminder('Dos', { dateTime: new Date(2030, 0, 10, 11) })];
  api.getPending.mockResolvedValue({ reminders: [a, b], more: false });
  api.updateReminderStatus.mockResolvedValue({ reminder: { ...a, statusId: 2 } });
  await show();
  screen.getByRole('checkbox', { name: 'Completar: Uno' }).focus();
  await userEvent.keyboard(' ');
  await waitFor(() =>
    expect(screen.queryByRole('checkbox', { name: 'Completar: Uno' })).toBeNull()
  );
  expect(screen.getByRole('checkbox', { name: 'Completar: Dos' })).toHaveFocus();
});

it('el buscador mira también pasos y notas, sin tildes, y suma lo que tiene el servidor', async () => {
  api.getPending.mockResolvedValue({
    reminders: [
      reminder('Viaje', { steps: [{ id: '1', text: 'Reservar avión', done: false }] }),
      reminder('Otra cosa'),
    ],
    more: false,
  });
  api.searchReminders.mockResolvedValue([reminder('Avión de papel', { statusId: 2 })]);
  await show();
  await userEvent.type(screen.getByLabelText('Buscar en recordatorios'), 'avion');
  expect(
    await screen.findByRole('checkbox', { name: 'Completar: Avión de papel' })
  ).toBeInTheDocument();
  expect(screen.getByRole('checkbox', { name: 'Completar: Viaje' })).toBeInTheDocument();
  expect(screen.queryByRole('checkbox', { name: 'Completar: Otra cosa' })).toBeNull();
  await userEvent.keyboard('{Escape}');
  expect(screen.getByLabelText('Buscar en recordatorios')).toHaveValue('');
  expect(await screen.findByRole('checkbox', { name: 'Completar: Otra cosa' })).toBeVisible();
});

it('el buscador no pide las palabras seguidas ni en orden', async () => {
  api.getPending.mockResolvedValue({
    reminders: [
      reminder('Viaje', { steps: [{ id: '1', text: 'Reservar avión', done: false }] }),
      reminder('Viaje en tren'),
    ],
    more: false,
  });
  await show();
  await userEvent.type(screen.getByLabelText('Buscar en recordatorios'), 'avion viaje');
  await waitFor(() =>
    expect(screen.queryByRole('checkbox', { name: 'Completar: Viaje en tren' })).toBeNull()
  );
  expect(screen.getByRole('checkbox', { name: 'Completar: Viaje' })).toBeInTheDocument();
});

describe('lista o semana', () => {
  it('el botón se recuerda en el aparato', async () => {
    await show();
    await userEvent.click(button('Semana'));
    expect(button('Semana')).toHaveAttribute('aria-pressed', 'true');
    expect(localStorage.getItem('remindersView')).toBe('week');
    expect(screen.getByRole('group', { name: 'Días de la semana' })).toBeInTheDocument();
  });

  it('«Semana» del menú la enseña sin cambiar la recordada', async () => {
    await show('/reminders?view=semana');
    expect(button('Semana')).toHaveAttribute('aria-pressed', 'true');
    expect(localStorage.getItem('remindersView')).toBeNull();
    await userEvent.click(button('Lista'));
    expect(here.search).toBe('');
    expect(button('Lista')).toHaveAttribute('aria-pressed', 'true');
  });
});

describe('mover uno que se repite', () => {
  const pill = reminder('Pastilla', { seriesId: 's', repeat: daily });
  const edit = async () => {
    api.getPending.mockResolvedValue({ reminders: [pill], more: false });
    api.updateReminder.mockResolvedValue({ reminder: pill });
    await show('/reminders?reminder=Pastilla');
    const dialog = within(await editor('Recordatorio: Pastilla'));
    await userEvent.selectOptions(dialog.getByRole('combobox', { name: 'Hora' }), '11');
    await userEvent.click(dialog.getByRole('button', { name: 'Guardar' }));
    expect(api.updateReminder).not.toHaveBeenCalled();
    return dialog;
  };

  it('«Solo esta vez» cambia esta y deja la repetición como estaba', async () => {
    await edit();
    expect(button(/^Solo esta vez/)).toHaveFocus();
    await userEvent.click(button(/^Solo esta vez/));
    const [id, patch, scope] = api.updateReminder.mock.calls[0]!;
    expect([id, scope]).toEqual(['Pastilla', 'one']);
    expect(patch).toMatchObject({ dateTime: new Date(2030, 0, 10, 11) });
    expect(patch).not.toHaveProperty('repeat');
  });

  it('«Esta y las siguientes» lo guarda sin alcance, y seguir editando quita la pregunta', async () => {
    const dialog = await edit();
    await userEvent.type(screen.getByLabelText('Título del recordatorio'), ' roja');
    expect(screen.queryByRole('button', { name: /^Solo esta vez/ })).toBeNull();
    await userEvent.click(dialog.getByRole('button', { name: 'Guardar' }));
    await userEvent.click(button(/^Esta y las siguientes/));
    expect(api.updateReminder.mock.calls[0]![2]).toBeUndefined();
  });

  it('completar con la hora cambiada hace la misma pregunta', async () => {
    api.getPending.mockResolvedValue({ reminders: [pill], more: false });
    const once = { ...pill, repeat: null };
    api.updateReminder.mockResolvedValue({ reminder: once });
    api.updateReminderStatus.mockResolvedValue({ reminder: { ...once, statusId: 2 } });
    await show('/reminders?reminder=Pastilla');
    const dialog = within(await editor('Recordatorio: Pastilla'));
    await userEvent.selectOptions(dialog.getByRole('combobox', { name: 'Hora' }), '11');
    await userEvent.click(dialog.getByRole('checkbox', { name: 'Completar: Pastilla' }));
    expect(api.updateReminder).not.toHaveBeenCalled();
    await userEvent.click(button(/^Solo esta vez/));
    expect(api.updateReminder.mock.calls[0]![2]).toBe('one');
    await waitFor(() => expect(api.updateReminderStatus).toHaveBeenCalledWith('Pastilla', 2));
  });
});

describe('ponerse al día', () => {
  const late = [7, 8].map(day =>
    reminder(`P${day}`, { title: 'Pastilla', seriesId: 's', dateTime: new Date(2030, 0, day, 9) })
  );
  beforeEach(() => {
    api.getPending.mockResolvedValue({
      reminders: [...late, reminder('P10', { title: 'Pastilla', seriesId: 's', repeat: daily })],
      more: false,
    });
    api.batchReminders.mockImplementation(async items =>
      items.map(item => ({
        reminder: { ...late.find(({ id }) => id === item.id)!, ...item },
      }))
    );
  });

  it('las veces de una serie van en una fila; «Dejar solo la última» se puede deshacer', async () => {
    await show();
    expect(section('Atrasados').queryByRole('checkbox')).toBeNull();
    await userEvent.click(button('Ponerse al día'));
    const dialog = within(screen.getByRole('dialog', { name: 'Ponerse al día' }));
    await userEvent.click(dialog.getByRole('button', { name: 'Dejar solo la última' }));
    expect(api.batchReminders).toHaveBeenLastCalledWith([{ id: 'P7', statusId: 2 }]);
    expect(dialog.queryByRole('button', { name: 'Dejar solo la última' })).toBeNull();
    expect(dialog.getByRole('button', { name: 'Hecho' })).toBeVisible();
    await userEvent.click(await screen.findByRole('button', { name: 'Deshacer' }));
    expect(api.batchReminders).toHaveBeenLastCalledWith([{ id: 'P7', statusId: 1 }]);
    expect(await dialog.findByRole('button', { name: 'Dejar solo la última' })).toBeVisible();
  });

  it('deshacer un cambio de día dice qué fecha espera y, si ya es otra, vuelve a pedir la lista', async () => {
    const before = { dateTime: new Date(2030, 0, 8, 9), hasTime: true, noticeBefore: null };
    const saved = { ...before, dateTime: new Date(2030, 0, 11, 9) };
    const loose = reminder('Dentista', before);
    api.getPending.mockResolvedValue({ reminders: [loose], more: false });
    api.batchReminders.mockResolvedValueOnce([{ reminder: { ...loose, ...saved } }]);
    await show();
    await userEvent.click(button('Ponerse al día'));
    await userEvent.click(button('Pasar a mañana'));
    api.batchReminders.mockRejectedValueOnce({
      isAxiosError: true,
      response: { status: 409, data: { error: { code: 'REMINDER_CHANGED' } } },
    });
    const loads = api.getPending.mock.calls.length;
    await userEvent.click(await screen.findByRole('button', { name: 'Deshacer' }));
    expect(api.batchReminders).toHaveBeenLastCalledWith([
      { id: 'Dentista', ...before, expected: saved },
    ]);
    expect(await screen.findByText(/la fecha se ha vuelto a cambiar/)).toBeInTheDocument();
    await waitFor(() => expect(api.getPending.mock.calls.length).toBeGreaterThan(loads));
  });

  it('si han llegado solo una parte, no ofrece dejar la última ni al completar una', async () => {
    api.getPending.mockResolvedValue({
      reminders: Array.from({ length: 1000 }, (_, n) =>
        reminder(`x${n}`, {
          seriesId: n ? 's' : null,
          dateTime: new Date(2030, 0, 1, 9, 0, n),
        })
      ),
      more: true,
    });
    api.updateReminderStatus.mockResolvedValue({ reminder: reminder('x0', { statusId: 2 }) });
    await show();
    await userEvent.click(screen.getByRole('checkbox', { name: 'Completar: x0' }));
    await userEvent.click(button('Ponerse al día'));
    expect(button('Hechas las 999')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Dejar solo la última' })).toBeNull();
  });

  it('tampoco si lo que llegó acaba en uno de hoy de todo el día', async () => {
    const today = reminder('Hoy', { hasTime: false, dateTime: new Date(2030, 0, 9, 12) });
    api.getPending.mockResolvedValue({ reminders: [...late, today], more: true });
    await show();
    await userEvent.click(button('Ponerse al día'));
    expect(button('Hechas las 2')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Dejar solo la última' })).toBeNull();
  });
});

it('el filtro de carpeta enseña solo lo suyo', async () => {
  vi.mocked(noteService.getGroups).mockResolvedValue({
    groups: [{ id: '3', name: 'Casa', color: '#fff' }],
  } as never);
  api.getPending.mockResolvedValue({
    reminders: [reminder('Dentista'), reminder('Persiana', { folderId: 3 })],
    more: false,
  });
  await show();
  await userEvent.click(await screen.findByRole('button', { name: 'Casa' }));
  expect(screen.queryByText('Dentista')).toBeNull();
  expect(screen.getByText('Persiana')).toBeVisible();
  await userEvent.click(button('Todas'));
  expect(screen.getByText('Dentista')).toBeVisible();
});
