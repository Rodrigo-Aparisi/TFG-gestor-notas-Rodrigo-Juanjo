import React from 'react';
import userEvent from '@testing-library/user-event';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import NoteCard from '../NoteCard';
import SharedNoteCard from '../SharedNoteCard';
import GroupNotes from '../../UserGroups/GroupNotes';
import { NotesProvider } from '../../../contexts/NotesContext';
import { draftStore } from '../../../services/draftStore';
import api, { noteService } from '../../../services/api';
import type { GroupNote, Note, SharedNote } from '../../../types';
vi.mock('../../../services/api', () => ({
  default: { put: vi.fn() },
  noteService: {
    updateSharedNote: vi.fn(),
    listNotePermissions: vi.fn(),
  },
}));
const shared = {
  id: 's',
  title: 'Título',
  content: 'Texto',
  version: 1,
  can_edit: true,
  images: [],
  include_images: false,
  shared_by: 'Otro',
  created_at: '2026-01-01',
  color: null,
} as SharedNote;
const props = {
  focusedNoteId: null,
  handleFocus: vi.fn(),
  handleFocusIndicatorClick: vi.fn(),
  autoResizeTextarea: vi.fn(),
};
beforeEach(() => {
  draftStore.clear();
  draftStore.activate('u');
});

it('abrir y cerrar una nota compartida tiene botones con nombre', async () => {
  const toggle = vi.fn();
  const view = render(
    <SharedNoteCard note={shared} {...props} handleFocusIndicatorClick={toggle} />
  );
  screen.getByRole('button', { name: 'Abrir en grande' }).focus();
  await userEvent.keyboard('{Enter}');
  expect(toggle).toHaveBeenCalledOnce();
  view.rerender(<SharedNoteCard note={shared} {...props} focusedNoteId={shared.id} />);
  expect(screen.getByRole('button', { name: 'Cerrar' })).toBeVisible();
  expect(screen.getByRole('textbox', { name: 'Título de la nota' }).tagName).toBe('TEXTAREA');
});

it('el formato se abre solo al activar y permite elegir con flechas', async () => {
  render(<SharedNoteCard note={shared} {...props} />);
  const button = screen.getByRole('button', { name: 'Listas' });
  await userEvent.hover(button);
  expect(screen.queryByRole('menu')).toBeNull();
  button.focus();
  await userEvent.keyboard('{Enter}{ArrowDown}');
  expect(screen.getByRole('menuitem', { name: 'Lista numerada' })).toHaveFocus();
  await userEvent.keyboard('{Enter}');
  expect(screen.getByDisplayValue(/1\./)).toBeInTheDocument();
});
it('una nota con is_marked verdadero muestra Marcar nota al salir de markedNotes', () => {
  const note: Note = {
    ...shared,
    content: 'Texto',
    user_id: 'u',
    is_pinned: false,
    is_marked: true,
    updated_at: shared.created_at,
  };
  const value: React.ComponentProps<typeof NotesProvider>['value'] = {
    ...props,
    editingNote: {},
    markedNotes: [note.id],
    activeGroup: 'main',
    groups: [],
    sharingNoteId: null,
    setSharingNoteId: vi.fn(),
    handleNoteChange: vi.fn(),
    handleUpdateNote: vi.fn(),
    handleDeleteNote: vi.fn(),
    handleToggleMark: vi.fn(),
    handleTogglePin: vi.fn(),
    handleImageUpload: vi.fn(),
    handleDeleteImage: vi.fn(),
    handleExportNote: vi.fn(),
    handleKeyDown: vi.fn(),
    insertList: vi.fn(),
    handleBlur: vi.fn(),
  };
  const view = render(
    <NotesProvider value={value}>
      <NoteCard note={note} />
    </NotesProvider>
  );
  expect(screen.getByRole('button', { name: 'Desmarcar nota' })).toHaveClass('marked');
  view.rerender(
    <NotesProvider value={{ ...value, markedNotes: [] }}>
      <NoteCard note={note} />
    </NotesProvider>
  );
  expect(screen.getByRole('button', { name: 'Marcar nota' })).not.toHaveClass('marked');
});
it('compartidas no guarda al salir sin cambios y conserva el fallo con reintento', async () => {
  vi.mocked(noteService.updateSharedNote)
    .mockRejectedValueOnce(new Error('Fallo'))
    .mockResolvedValue({ note: { ...shared, title: 'Nueva', version: 2 } });
  render(<SharedNoteCard note={shared} {...props} />);
  await act(async () => {
    fireEvent.blur(screen.getByDisplayValue('Título'));
  });
  expect(noteService.updateSharedNote).not.toHaveBeenCalled();
  fireEvent.change(screen.getByDisplayValue('Título'), { target: { value: 'Nueva' } });
  await act(async () => {
    fireEvent.blur(screen.getByDisplayValue('Nueva'));
  });
  expect(screen.getByDisplayValue('Nueva')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
  expect(await screen.findByText('Guardado')).toBeInTheDocument();
  expect(noteService.updateSharedNote).toHaveBeenLastCalledWith('s', {
    title: 'Nueva',
    version: 1,
  });
});
it('las listas compartidas cambian el valor React sin enfocar la tarjeta', () => {
  render(<SharedNoteCard note={shared} {...props} />);
  fireEvent.click(screen.getByTitle('Listas'));
  fireEvent.click(screen.getByText('Lista con viñetas'));
  expect((screen.getByDisplayValue(/•/) as HTMLTextAreaElement).value).toContain('•');
});
it('can_edit falso deja Exportar y quita edición, imagen y Eliminar', () => {
  const note = { ...shared, id: 'g', group_id: 'grupo', can_edit: false } as unknown as GroupNote;
  const view = render(
    <GroupNotes
      note={note}
      currentUserId="u"
      onEditNote={vi.fn()}
      onDeleteNote={vi.fn()}
      handleImageUpload={vi.fn()}
      handleExportNote={vi.fn()}
    />
  );
  expect((screen.getByDisplayValue('Título') as HTMLInputElement).readOnly).toBe(true);
  expect(screen.queryByText('Eliminar')).toBeNull();
  expect(view.container.querySelector('input[type="file"]')).toBeNull();
  expect(screen.getByTitle('Exportar nota')).toBeInTheDocument();
});
it('U11 el botón que abre la ventana de imprimir lo dice', () => {
  const note = { ...shared, id: 'g', group_id: 'grupo', can_edit: false } as unknown as GroupNote;
  const group = render(
    <GroupNotes
      note={note}
      currentUserId="u"
      onEditNote={vi.fn()}
      onDeleteNote={vi.fn()}
      handleExportNote={vi.fn()}
    />
  );
  fireEvent.click(screen.getByTitle('Exportar nota'));
  expect(screen.getByRole('menuitem', { name: 'Imprimir / PDF' })).toBeInTheDocument();
  group.unmount();
  render(<SharedNoteCard note={{ ...shared, can_edit: false }} {...props} />);
  fireEvent.click(screen.getByRole('button', { name: 'Exportar' }));
  expect(screen.getByRole('menuitem', { name: 'Imprimir / PDF' })).toBeInTheDocument();
});
it('una nota de grupo envía solo el campo cambiado, sin versión', async () => {
  const note = { ...shared, id: 'g', group_id: 'grupo', can_edit: true } as unknown as GroupNote;
  vi.mocked(api.put).mockResolvedValue({ data: { note: { ...note, title: 'Nueva' } } });
  render(<GroupNotes note={note} currentUserId="u" onEditNote={vi.fn()} onDeleteNote={vi.fn()} />);
  fireEvent.change(screen.getByDisplayValue('Título'), { target: { value: 'Nueva' } });
  await act(async () => {
    fireEvent.blur(screen.getByDisplayValue('Nueva'));
  });
  expect(api.put).toHaveBeenCalledWith('/user-groups/grupo/notes/g', { title: 'Nueva' });
});

it('Tab en una nota compartida mueve el foco y no escribe nada', () => {
  render(<SharedNoteCard note={shared} {...props} />);
  // fireEvent devuelve false cuando alguien llama a preventDefault.
  expect(fireEvent.keyDown(screen.getByDisplayValue('Texto'), { key: 'Tab' })).toBe(true);
  expect(screen.getByDisplayValue('Texto')).toBeInTheDocument();
});
const own: Note = {
  ...shared,
  content: 'Texto',
  user_id: 'u',
  is_pinned: false,
  is_marked: false,
  updated_at: shared.created_at,
};
const renderOwn = (handleFocus: () => void, sharingNoteId: string | null = null) => {
  const noop = vi.fn();
  const value: React.ComponentProps<typeof NotesProvider>['value'] = {
    ...props,
    handleFocus,
    editingNote: {},
    markedNotes: [],
    activeGroup: 'main',
    groups: [],
    sharingNoteId,
    setSharingNoteId: noop,
    handleNoteChange: noop,
    handleUpdateNote: noop,
    handleDeleteNote: noop,
    handleToggleMark: noop,
    handleTogglePin: noop,
    handleImageUpload: noop,
    handleDeleteImage: noop,
    handleExportNote: noop,
    handleKeyDown: noop,
    insertList: noop,
    handleBlur: noop,
  };
  return render(
    <NotesProvider value={value}>
      <NoteCard note={own} />
    </NotesProvider>
  );
};
it('usar los menús o elegir una imagen no abre la nota', () => {
  const handleFocus = vi.fn();
  renderOwn(handleFocus);
  fireEvent.click(screen.getByTitle('Listas'));
  fireEvent.click(screen.getByText('Lista con viñetas'));
  fireEvent.click(screen.getByTitle('Exportar'));
  expect(screen.getByRole('menuitem', { name: 'Imprimir / PDF' })).toBeInTheDocument();
  fireEvent.click(screen.getByText('TXT'));
  fireEvent.click(screen.getByTitle('Insertar imagen'));
  expect(handleFocus).not.toHaveBeenCalled();
});

it('usar el panel de compartir no abre la nota', async () => {
  vi.mocked(noteService.listNotePermissions).mockResolvedValue({ permissions: [] });
  const handleFocus = vi.fn();
  const { container } = renderOwn(handleFocus, own.id);
  await waitFor(() => expect(noteService.listNotePermissions).toHaveBeenCalled());
  await act(async () => {});
  fireEvent.click(container.querySelector('.share-note-section input')!);
  expect(handleFocus).not.toHaveBeenCalled();
});

it('el título de una nota compartida es de una sola línea', async () => {
  render(<SharedNoteCard note={shared} {...props} />);
  const title = screen.getByRole('textbox', { name: 'Título de la nota' });
  await userEvent.type(title, '{Enter}');
  expect(title).toHaveValue('Título');
  await userEvent.clear(title);
  await userEvent.paste('Lista\n de la\r\ncompra');
  expect(title).toHaveValue('Lista de la compra');
});
it('el título de una nota de grupo es de una sola línea', async () => {
  const note = { ...shared, id: 'g', group_id: 'grupo', can_edit: true } as unknown as GroupNote;
  render(<GroupNotes note={note} currentUserId="u" onEditNote={vi.fn()} onDeleteNote={vi.fn()} />);
  const title = screen.getByRole('textbox', { name: 'Título de la nota' });
  await userEvent.type(title, '{Enter}');
  expect(title).toHaveValue('Título');
  await userEvent.clear(title);
  await userEvent.paste('Lista\nde la compra');
  expect(title).toHaveValue('Lista de la compra');
});
