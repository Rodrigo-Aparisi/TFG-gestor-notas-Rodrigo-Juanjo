/**
 * La navegación con sesión: barra lateral en el ordenador y barra inferior en el móvil. Las dos
 * están siempre en la página y el CSS enseña una, así que cada prueba mira dentro de la suya.
 */
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import Navigation from '../Navigation';
import { FoldersProvider } from '../../../contexts/FoldersContext';
import { TemplatesProvider } from '../../../contexts/TemplatesContext';
import { noteService, templateService } from '../../../services/api';
import { openMenu } from '../../__tests__/openMenu';

const mockLogout = vi.fn();
vi.mock('../../../contexts/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 'user-1', username: 'ana_prueba', email: 'ana@example.test' },
    isAuthenticated: true,
    logout: mockLogout,
  }),
}));
vi.mock('../../../services/api', () => ({
  noteService: { getGroups: vi.fn() },
  templateService: { list: vi.fn() },
}));

const plain = {
  id: 'compra',
  name: 'Compra',
  title: 'Compra',
  content: '- [ ] Pan',
  folderId: null,
  reminder: null,
  repeat: null,
  isDiary: false,
  version: 1,
};
let here: ReturnType<typeof useLocation>;
const Here = () => {
  here = useLocation();
  return null;
};
const show = async (path: string) => {
  const view = render(
    <MemoryRouter initialEntries={[path]}>
      <TemplatesProvider account="user-1">
        <FoldersProvider account="user-1">
          <Navigation />
          <Here />
        </FoldersProvider>
      </TemplatesProvider>
    </MemoryRouter>
  );
  await screen.findByRole('link', { name: 'Trabajo' });
  return view;
};
const side = () => within(screen.getByRole('navigation', { name: 'Principal' }));
const bottom = () => within(screen.getByRole('navigation', { name: 'Principal, en el móvil' }));

beforeEach(() => {
  mockLogout.mockReset();
  (templateService.list as Mock).mockResolvedValue({ templates: [plain] });
  (noteService.getGroups as Mock).mockResolvedValue({
    groups: [
      { id: '1', name: 'Trabajo', color: '#123456', note_ids: [] },
      { id: '2', name: 'Casa', color: '#123456', note_ids: [] },
    ],
  });
});

describe('dónde estás', () => {
  it.each([
    ['/notes', 'Todas las notas'],
    ['/notes?group=2', 'Casa'],
    ['/day', 'Hoy'],
    ['/day/2026-12-20', 'Hoy'],
    ['/trash', 'Papelera'],
    ['/groups', 'Compartido'],
    ['/reminders', 'Recordatorios'],
    ['/templates', 'Plantillas'],
    ['/templates/abc', 'Plantillas'],
    ['/settings', 'Mi cuenta'],
  ])('la barra lateral, en %s, marca solo «%s»', async (path, name) => {
    await show(path);
    const marked = side()
      .getAllByRole('link')
      .filter(link => link.getAttribute('aria-current') === 'page');
    expect(marked).toEqual([side().getByRole('link', { name })]);
  });

  it.each([
    ['/notes?group=2', 'Notas'],
    ['/groups', 'Compartido'],
    ['/reminders', 'Recordatorios'],
  ])('la del móvil, en %s, marca solo «%s»', async (path, name) => {
    await show(path);
    const marked = bottom()
      .getAllByRole('link')
      .filter(link => link.getAttribute('aria-current') === 'page');
    expect(marked).toEqual([bottom().getByRole('link', { name })]);
  });
});

describe('nueva nota', () => {
  it('desde otra página va a las notas con el editor abierto', async () => {
    await show('/reminders');
    await userEvent.click(side().getByRole('button', { name: 'Nueva nota' }));
    expect(here.pathname).toBe('/notes');
    expect(here.search).toMatch(/^\?note=new%3A/);
    expect(here.state).toEqual({ openedNote: true });
  });

  it('dentro de una carpeta se queda en ella', async () => {
    await show('/notes?group=2');
    await userEvent.click(bottom().getByRole('button', { name: 'Nueva nota' }));
    expect(here.search).toMatch(/^\?group=2&note=new%3A/);
  });

  it('en Compartido no se lleva el grupo de personas a tus notas', async () => {
    await show('/groups?group=77');
    await userEvent.click(side().getByRole('button', { name: 'Nueva nota' }));
    expect(here.pathname).toBe('/notes');
    expect(new URLSearchParams(here.search).get('group')).toBeNull();
  });
});

describe('mantener pulsado «Nueva nota»', () => {
  const plus = () => bottom().getByRole('button', { name: 'Nueva nota' });
  const sheet = () => screen.queryByRole('dialog', { name: 'Empezar con' });
  const hold = async (ms: number) => {
    fireEvent.pointerDown(plus(), { button: 0 });
    await act(() => new Promise(resolve => setTimeout(resolve, ms)));
    fireEvent.pointerUp(plus());
    fireEvent.click(plus(), { detail: 1 });
  };

  it('deja elegir con qué empezar, sin abrir además una vacía', async () => {
    await show('/reminders/otra');
    await hold(500);
    expect(here.pathname).toBe('/reminders/otra');
    const names = within(sheet()!)
      .getAllByRole('listitem')
      .map(item => item.textContent);
    expect(names).toEqual([
      'Nota vacía',
      expect.stringMatching(/^HoyLa nota del \d+ de /),
      'Compra',
    ]);
    await userEvent.click(within(sheet()!).getByRole('button', { name: 'Compra' }));
    expect(sheet()).not.toBeInTheDocument();
    expect(here.pathname).toBe('/notes');
    expect(here.search).toMatch(/^\?note=new%3A/);
  });

  it('una pulsación corta sigue abriendo una nota vacía', async () => {
    await show('/day');
    await hold(50);
    expect(sheet()).not.toBeInTheDocument();
    expect(here.pathname).toBe('/notes');
  });

  it('el botón derecho también lo abre, y desde ahí se va a Hoy', async () => {
    await show('/notes');
    fireEvent.contextMenu(side().getByRole('button', { name: 'Nueva nota' }));
    await userEvent.click(within(sheet()!).getByRole('button', { name: /^Hoy/ }));
    expect(here.pathname).toBe('/day');
    // Lo siguiente es una pulsación normal.
    await userEvent.click(side().getByRole('button', { name: 'Nueva nota' }));
    expect(here.pathname).toBe('/notes');
  });
});

it('«Semana» lleva a los recordatorios con la semana puesta, desde las dos barras', async () => {
  await show('/notes');
  expect(side().getByRole('link', { name: 'Semana' })).toHaveAttribute(
    'href',
    '/reminders?view=semana'
  );
  await openMenu('Más');
  await userEvent.click(screen.getByRole('menuitem', { name: 'Semana' }));
  await waitFor(() => expect(here.pathname + here.search).toBe('/reminders?view=semana'));
});

it('en Recordatorios, el «+» del móvil crea un recordatorio', async () => {
  await show('/reminders?view=semana');
  await userEvent.click(bottom().getByRole('button', { name: 'Nuevo recordatorio' }));
  expect(here.pathname + here.search).toBe('/reminders?view=semana&reminder=nuevo');
  expect(here.state).toEqual({ openedReminder: true });
});

it('«Más» lleva a la papelera, a la copia del teléfono, a la cuenta y a la semana', async () => {
  await show('/notes');
  await openMenu('Más');
  expect(screen.getAllByRole('menuitem').map(item => item.textContent)).toEqual([
    'Semana',
    'PlantillasLas tuyas y la de cada día',
    'Papelera',
    'Captura rápida',
    'En este dispositivo',
    'Mi cuenta',
    'Cerrar sesión',
  ]);
  await userEvent.click(screen.getByRole('menuitem', { name: 'Papelera' }));
  await waitFor(() => expect(here.pathname).toBe('/trash'));
});

describe('cerrar sesión', () => {
  const leave = async () => {
    await show('/notes');
    await openMenu('Más');
    await userEvent.click(screen.getByRole('menuitem', { name: 'Cerrar sesión' }));
  };

  it('espera a que termine antes de ir a la entrada', async () => {
    let finish!: (closed: boolean) => void;
    mockLogout.mockReturnValue(new Promise<boolean>(resolve => (finish = resolve)));
    await leave();
    expect(mockLogout).toHaveBeenCalledTimes(1);
    expect(here.pathname).toBe('/notes');
    await act(async () => finish(true));
    await waitFor(() => expect(here.pathname).toBe('/login'));
  });

  it('si se cancela, no se mueve', async () => {
    mockLogout.mockResolvedValue(false);
    await leave();
    await act(async () => {});
    expect(here.pathname).toBe('/notes');
  });
});
