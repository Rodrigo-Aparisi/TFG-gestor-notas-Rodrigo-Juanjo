import React from 'react';
import userEvent from '@testing-library/user-event';
import { render, screen, waitFor } from '@testing-library/react';
import NoteCard from '../NoteCard';
import SharedNoteCard from '../SharedNoteCard';
import GroupNotesGrid from '../../UserGroups/GroupNotesGrid';
import { NotesProvider } from '../../../contexts/NotesContext';
import { draftStore } from '../../../services/draftStore';
import type { GroupNote, Note, SharedNote } from '../../../types';
vi.mock('../../../services/api', () => ({ default: {}, noteService: {} }));

const base = {
  id: 'n',
  title: 'Compra',
  content: 'Pan y leche',
  color: null,
  images: [],
  created_at: '2026-01-01',
  updated_at: '2026-01-01',
  user_id: 'u',
  is_pinned: false,
  is_marked: false,
};
const shared = {
  ...base,
  can_edit: true,
  include_images: false,
  shared_by: 'Otro',
} as SharedNote;
const team = {
  ...base,
  group_id: 'g',
  created_by_username: 'Otro',
  can_edit: true,
} as GroupNote;

const own = (markedNotes: string[] = [], note: Partial<Note> = {}) => {
  const value = {
    markedNotes,
    activeGroup: 'main',
    groups: [],
    openNote: vi.fn(),
    handleDeleteNote: vi.fn().mockResolvedValue(undefined),
    handleToggleMark: vi.fn().mockResolvedValue(undefined),
    handleTogglePin: vi.fn().mockResolvedValue(undefined),
    handleExportNote: vi.fn(),
    sharingNoteId: null,
    setSharingNoteId: vi.fn(),
  };
  render(
    <NotesProvider value={value}>
      <NoteCard note={{ ...base, ...note } as Note} />
    </NotesProvider>
  );
  return value;
};
const group = (note: Partial<GroupNote> = {}) => {
  const props = { onOpen: vi.fn(), onDelete: vi.fn(), onTogglePin: vi.fn(), onExport: vi.fn() };
  render(<GroupNotesGrid notes={[{ ...team, ...note }]} {...props} />);
  return props;
};
const choose = async (name: string) => {
  await userEvent.click(screen.getByRole('button', { name: 'Más acciones' }));
  await userEvent.click(screen.getByRole('menuitem', { name }));
};
const options = async () => {
  await userEvent.click(screen.getByRole('button', { name: 'Más acciones' }));
  return screen.getAllByRole('menuitem').map(item => item.textContent);
};

beforeEach(() => {
  draftStore.clear();
  draftStore.activate('u');
});

it('cada tarjeta se abre con el teclado por su nombre', async () => {
  const { openNote } = own();
  screen.getByRole('button', { name: 'Compra' }).focus();
  await userEvent.keyboard('{Enter}');
  expect(openNote).toHaveBeenCalledExactlyOnceWith('n');
});

it('una nota sin título se llama como su primera línea', () => {
  own([], { title: '', content: 'Llamar al banco\nMañana' });
  expect(screen.getByRole('button', { name: 'Llamar al banco' })).toBeVisible();
});

it('fijar, compartir, exportar y borrar no abren la nota', async () => {
  const value = own();
  await userEvent.click(screen.getByRole('button', { name: 'Fijar nota' }));
  expect(value.handleTogglePin).toHaveBeenCalledExactlyOnceWith('n');
  await choose('Compartir');
  expect(value.setSharingNoteId).toHaveBeenCalledExactlyOnceWith('n');
  await choose('Descargar TXT');
  expect(value.handleExportNote).toHaveBeenCalledExactlyOnceWith('txt', 'n');
  await choose('Mover a la papelera');
  expect(value.handleDeleteNote).toHaveBeenCalledExactlyOnceWith('n');
  expect(value.openNote).not.toHaveBeenCalled();
});

it('las casillas solo aparecen al elegir "Seleccionar varias"', async () => {
  const value = own();
  expect(screen.queryByRole('checkbox')).toBeNull();
  await choose('Seleccionar varias');
  expect(value.handleToggleMark).toHaveBeenCalledExactlyOnceWith('n');
});

it('con una selección, la casilla de la tarjeta la marca y la desmarca', async () => {
  const value = own(['n']);
  const box = screen.getByRole('checkbox', { name: 'Desmarcar nota: Compra' });
  expect(box).toBeChecked();
  await userEvent.click(box);
  expect(value.handleToggleMark).toHaveBeenCalledExactlyOnceWith('n');
  expect(value.openNote).not.toHaveBeenCalled();
  expect(await options()).not.toContain('Seleccionar varias');
});

it('la nota compartida se abre y se exporta', async () => {
  const props = { onOpen: vi.fn(), onLeave: vi.fn(), onExport: vi.fn() };
  render(<SharedNoteCard note={shared} {...props} />);
  await choose('Imprimir / PDF');
  expect(props.onExport).toHaveBeenCalledExactlyOnceWith('pdf', 'n');
  expect(props.onOpen).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole('button', { name: 'Compra' }));
  expect(props.onOpen).toHaveBeenCalledExactlyOnceWith('n');
});

it('en un grupo, quien puede editar también fija y elimina', async () => {
  const props = group();
  await userEvent.click(screen.getByRole('button', { name: 'Fijar nota' }));
  expect(props.onTogglePin).toHaveBeenCalledExactlyOnceWith('n');
  await choose('Eliminar');
  expect(props.onDelete).toHaveBeenCalledExactlyOnceWith('n');
  expect(props.onOpen).not.toHaveBeenCalled();
});

it('en un grupo, quien solo lee puede abrir y exportar, nada más', async () => {
  const props = group({ can_edit: false });
  expect(screen.queryByRole('button', { name: 'Fijar nota' })).toBeNull();
  await userEvent.click(screen.getByRole('button', { name: 'Compra' }));
  expect(props.onOpen).toHaveBeenCalledExactlyOnceWith('n');
  expect(await options()).toEqual(['Imprimir / PDF', 'Descargar TXT']);
});

describe('el foco al desaparecer una tarjeta', () => {
  const grid = (ids: string[]) => (
    <main>
      <GroupNotesGrid
        notes={ids.map(id => ({ ...team, id, title: `Nota ${id}` }))}
        onOpen={vi.fn()}
        onDelete={vi.fn()}
        onTogglePin={vi.fn()}
        onExport={vi.fn()}
      />
    </main>
  );

  it('borrada la que lo tenía, pasa al contenido de la página', async () => {
    const { rerender } = render(grid(['a', 'b']));
    screen.getByRole('button', { name: 'Nota a' }).focus();
    rerender(grid(['b']));
    await waitFor(() => expect(screen.getByRole('main')).toHaveFocus());
  });

  it('si el foco está en otra parte, no se toca', async () => {
    const { rerender } = render(grid(['a', 'b']));
    screen.getByRole('button', { name: 'Nota b' }).focus();
    rerender(grid(['b']));
    await Promise.resolve();
    expect(screen.getByRole('button', { name: 'Nota b' })).toHaveFocus();
  });

  it('si la tarjeta se vuelve a crear en otra columna, lo conserva', async () => {
    const column = (name: string) => <div key={name}>{grid(['a'])}</div>;
    const { rerender } = render(column('uno'));
    screen.getByRole('button', { name: 'Nota a' }).focus();
    rerender(column('dos'));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Nota a' })).toHaveFocus());
  });
});
