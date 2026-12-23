import React from 'react';
import userEvent from '@testing-library/user-event';
import { ConfirmHost } from '../../components/ConfirmHost';
import WeekViewPopup from '../../components/Reminders/WeekViewPopup';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import Notes from '../Notes';
import { FoldersProvider } from '../../contexts/FoldersContext';
import Groups from '../Groups';
import Reminders from '../Reminders';
import ForgotPassword from '../ForgotPassword';
import api, { noteService, calendarService } from '../../services/api';

vi.mock('../../contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'u' } }) }));
vi.mock('../../hooks/useGroupInvitations', () => ({
  useGroupInvitations: () => ({
    incoming: [],
    managed: [],
    busy: false,
    error: '',
    reload: vi.fn(),
  }),
}));
vi.mock('../../services/api', () => ({
  default: { get: vi.fn(), post: vi.fn() },
  noteService: {
    getNotes: vi.fn(),
    getGroups: vi.fn(),
    getSharedNotes: vi.fn(),
    getUserSortPreferences: vi.fn(),
  },
  calendarService: { getReminders: vi.fn() },
}));
beforeEach(() => {
  vi.mocked(noteService.getNotes).mockResolvedValue({ notes: [] });
  vi.mocked(noteService.getGroups).mockResolvedValue({ groups: [] });
  vi.mocked(noteService.getSharedNotes).mockResolvedValue({ sharedNotes: [] });
  vi.mocked(noteService.getUserSortPreferences).mockResolvedValue({});
  vi.mocked(api.get).mockResolvedValue({ data: { groups: [] } });
  vi.mocked(calendarService.getReminders).mockResolvedValue({ reminders: [] });
});

it('Escape pregunta por el borrador y conserva la semana al cancelar', async () => {
  const close = vi.fn();
  render(
    <MemoryRouter>
      <WeekViewPopup onClose={close} />
      <ConfirmHost />
    </MemoryRouter>
  );
  expect(screen.getByRole('dialog', { name: 'Vista Semanal' })).toBeVisible();
  await userEvent.click(screen.getByRole('button', { name: 'Nuevo recordatorio' }));
  await userEvent.type(
    screen.getByRole('textbox', { name: 'Título del recordatorio' }),
    'Pendiente'
  );
  screen.getByRole('combobox', { name: 'Estado' }).focus();
  await userEvent.keyboard('{Escape}');
  expect(await screen.findByRole('dialog', { name: 'Descartar recordatorio' })).toBeVisible();
  await userEvent.keyboard('{Escape}');
  expect(screen.queryByRole('dialog', { name: 'Descartar recordatorio' })).toBeNull();
  expect(close).not.toHaveBeenCalled();
  expect(screen.getByRole('textbox', { name: 'Título del recordatorio' })).toHaveValue('Pendiente');
});

it.each(['notas', 'compartidas', 'grupos', 'recordatorios', 'carpetas'])(
  '%s distingue carga, fallo y vacío y permite reintentar',
  async kind => {
    let reject!: (reason: unknown) => void;
    const pending = new Promise<never>((_, fail) => {
      reject = fail;
    });
    const request =
      kind === 'notas'
        ? vi.mocked(noteService.getNotes)
        : kind === 'compartidas'
          ? vi.mocked(noteService.getSharedNotes)
          : kind === 'grupos'
            ? vi.mocked(api.get)
            : kind === 'carpetas'
              ? vi.mocked(noteService.getGroups)
              : vi.mocked(calendarService.getReminders);
    request.mockReturnValueOnce(pending);
    render(
      <MemoryRouter>
        <FoldersProvider account="u">
          {kind === 'grupos' ? <Groups /> : kind === 'recordatorios' ? <Reminders /> : <Notes />}
        </FoldersProvider>
      </MemoryRouter>
    );
    if (kind === 'compartidas') {
      // La carga inicial ya está en curso: cambiar de pestaña no debe duplicarla.
      fireEvent.click(screen.getByRole('tab', { name: 'Notas Compartidas' }));
    }
    const label =
      kind === 'compartidas' ? 'notas compartidas' : kind === 'carpetas' ? 'carpetas' : kind;
    expect(screen.getByRole('status', { name: `Carga de ${label}` })).toHaveTextContent('Cargando');
    await act(async () => {
      reject(new Error('Network Error'));
    });
    expect(
      await screen.findByText(
        `No se pudieron cargar ${label === 'grupos' || label === 'recordatorios' ? 'los' : 'las'} ${label}`
      )
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: `Reintentar ${label}` }));
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: `Reintentar ${label}` })).toBeNull()
    );
    const empty =
      kind === 'notas'
        ? 'No hay notas para mostrar'
        : kind === 'compartidas'
          ? 'No tienes notas compartidas'
          : kind === 'grupos'
            ? 'No hay grupos para mostrar'
            : kind === 'carpetas'
              ? 'No hay carpetas'
              : 'No hay recordatorios para mostrar';
    expect(screen.getByText(empty)).toBeInTheDocument();
  }
);

it('recuperar contraseña presenta error objeto como texto', async () => {
  vi.mocked(api.post).mockRejectedValue({
    response: { data: { error: { message: 'No se pudo enviar', code: 'CUSTOM' } } },
  });
  render(
    <MemoryRouter>
      <ForgotPassword />
    </MemoryRouter>
  );
  fireEvent.change(screen.getByLabelText('Correo electrónico'), {
    target: { value: 'uno@example.test' },
  });
  fireEvent.submit(screen.getByRole('button', { name: /Enviar/ }).closest('form')!);
  expect(await screen.findByText('No se pudo enviar')).toBeInTheDocument();
});

it('la vista semanal no enseña una semana vacía si no pudo cargarla', async () => {
  vi.mocked(calendarService.getReminders).mockRejectedValueOnce(new Error('Network Error'));
  render(
    <MemoryRouter>
      <WeekViewPopup onClose={() => {}} />
    </MemoryRouter>
  );
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'No se pudieron cargar los recordatorios'
  );
  fireEvent.click(screen.getByRole('button', { name: 'Reintentar recordatorios' }));
  await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
  expect(calendarService.getReminders).toHaveBeenCalledTimes(2);
});

it('la ventana semanal conserva el formulario y el foco mientras carga otra semana', async () => {
  render(
    <MemoryRouter>
      <WeekViewPopup onClose={() => {}} />
    </MemoryRouter>
  );
  await waitFor(() => expect(screen.queryByText('Cargando calendario...')).toBeNull());
  fireEvent.click(screen.getByRole('button', { name: 'Nuevo recordatorio' }));
  const date = screen.getByLabelText('Fecha del recordatorio') as HTMLInputElement;
  date.focus();
  vi.mocked(calendarService.getReminders).mockReturnValueOnce(new Promise(() => {}));
  fireEvent.change(date, { target: { value: '2027-03-01' } });
  expect(screen.getByText('Cargando calendario...')).toBeInTheDocument();
  // La semana no se quita mientras tanto: si se quitara, el formulario saltaría de sitio
  expect(document.querySelector('.weekdays-header')).not.toBeNull();
  expect(document.activeElement).toBe(date);
  expect(date).toHaveValue('2027-03-01');
});
it('la ventana semanal no tapa la semana cargada con el fallo de la anterior', async () => {
  let failFirst!: (reason: unknown) => void;
  vi.mocked(calendarService.getReminders).mockReturnValueOnce(
    new Promise<never>((_, fail) => {
      failFirst = fail;
    })
  );
  const { baseElement } = render(
    <MemoryRouter>
      <WeekViewPopup onClose={() => {}} />
    </MemoryRouter>
  );
  fireEvent.click(screen.getByRole('button', { name: 'Semana siguiente' }));
  await waitFor(() => expect(baseElement.querySelector('.weekdays-header')).not.toBeNull());
  await act(async () => failFirst(new Error('Network Error')));
  expect(screen.queryByRole('alert')).toBeNull();
  expect(baseElement.querySelector('.weekdays-header')).not.toBeNull();
});

const plainNote = {
  id: 'n',
  title: 'Lista de la compra',
  content: 'Leche',
  images: [],
  user_id: 'u',
  is_pinned: false,
  is_marked: false,
  color: null,
  created_at: '2026-12-01',
  updated_at: '2026-12-01',
  is_deleted: false,
  deleted_at: null,
};
it('con un filtro sin resultados no dice que no haya notas', async () => {
  vi.mocked(noteService.getNotes).mockResolvedValue({ notes: [plainNote] });
  render(
    <MemoryRouter>
      <FoldersProvider account="u">
        <Notes />
      </FoldersProvider>
    </MemoryRouter>
  );
  await screen.findByRole('button', { name: 'Lista de la compra' });
  fireEvent.click(screen.getByTitle('Buscar en notas'));
  fireEvent.change(screen.getByPlaceholderText('Buscar en notas...'), { target: { value: 'zzz' } });
  expect(
    await screen.findByText('Ninguna nota coincide con la búsqueda o los filtros')
  ).toBeInTheDocument();
  expect(screen.queryByText('No hay notas para mostrar')).toBeNull();
});

it('sin notas invita a crear la primera', async () => {
  vi.mocked(noteService.getNotes).mockResolvedValue({ notes: [] });
  render(
    <MemoryRouter>
      <FoldersProvider account="u">
        <Notes />
      </FoldersProvider>
    </MemoryRouter>
  );
  expect(await screen.findByText('Crea la primera con el botón Nueva nota.')).toBeInTheDocument();
});
