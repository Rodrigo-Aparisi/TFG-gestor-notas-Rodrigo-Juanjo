import React from 'react';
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
  calendarService: {
    getPending: vi.fn(),
    getDone: vi.fn(),
    getReminders: vi.fn(),
    searchReminders: vi.fn(),
  },
}));
beforeEach(() => {
  vi.mocked(noteService.getNotes).mockResolvedValue({ notes: [] });
  vi.mocked(noteService.getGroups).mockResolvedValue({ groups: [] });
  vi.mocked(noteService.getSharedNotes).mockResolvedValue({ sharedNotes: [] });
  vi.mocked(noteService.getUserSortPreferences).mockResolvedValue({});
  vi.mocked(api.get).mockResolvedValue({ data: { groups: [] } });
  vi.mocked(calendarService.getPending).mockResolvedValue({ reminders: [], more: false });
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
              : vi.mocked(calendarService.getPending);
    request.mockClear().mockReturnValueOnce(pending);
    render(
      <MemoryRouter>
        <FoldersProvider account="u">
          {kind === 'grupos' || kind === 'compartidas' ? (
            <Groups />
          ) : kind === 'recordatorios' ? (
            <Reminders />
          ) : (
            <Notes />
          )}
        </FoldersProvider>
      </MemoryRouter>
    );
    const label =
      kind === 'compartidas' ? 'notas compartidas' : kind === 'carpetas' ? 'carpetas' : kind;
    expect(screen.getByRole('status', { name: `Carga de ${label}` })).toHaveTextContent('Cargando');
    await waitFor(() => expect(request).toHaveBeenCalled());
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
            ? /^No hay grupos para mostrar/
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
