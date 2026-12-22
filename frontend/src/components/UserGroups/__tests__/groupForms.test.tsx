import * as confirmDialogs from '../../../utils/confirmDialog';
import React from 'react';
import { act, render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { it, expect, vi } from 'vitest';
import CreateGroupNoteForm from '../CreateGroupNoteForm';
import { ConfirmHost } from '../../ConfirmHost';
import GroupOfMembersList from '../GroupOfMembersList';
import { GroupMember } from '../../../types';
import { tokenStore } from '../../../services/tokenStore';
it('G11 no cierra la nota que no se creó', async () => {
  const create = vi.fn().mockResolvedValue(false);
  render(
    <CreateGroupNoteForm
      newNote={{ title: 'Título', content: 'Texto' }}
      isLoading={false}
      setNewNote={vi.fn()}
      handleCreateNote={create}
      autoResizeTextarea={vi.fn()}
    />
  );
  fireEvent.click(screen.getByPlaceholderText('Añade una nota...'));
  fireEvent.click(screen.getByRole('button', { name: /Crear/ }));
  await waitFor(() => expect(create).toHaveBeenCalledOnce());
  expect(screen.getByDisplayValue('Texto')).toBeVisible();
});
it('crear una nota de grupo sin título lo dice junto al campo y no la envía', () => {
  const create = vi.fn();
  render(
    <CreateGroupNoteForm
      newNote={{ title: '', content: 'Texto' }}
      isLoading={false}
      setNewNote={vi.fn()}
      handleCreateNote={create}
      autoResizeTextarea={vi.fn()}
    />
  );
  fireEvent.click(screen.getByPlaceholderText('Añade una nota...'));
  fireEvent.click(screen.getByRole('button', { name: /Crear/ }));
  const title = screen.getByRole('textbox', { name: 'Título de la nueva nota' });
  expect(create).not.toHaveBeenCalled();
  expect(title).toBeInvalid();
  expect(title).toHaveAccessibleDescription('Escribe un título para crear la nota');
  expect(title).toHaveFocus();
  fireEvent.change(title, { target: { value: 'Compra' } });
  expect(title).toBeValid();
});
it('G4 rol fallido mantiene el anterior', async () => {
  const change = vi.fn().mockResolvedValue(false);
  render(
    <GroupOfMembersList
      members={
        [
          { id: 'a', user_id: 'a', username: 'Ana', role: 'owner' },
          { id: 'b', user_id: 'b', username: 'Bea', role: 'member' },
        ] as GroupMember[]
      }
      currentUserId="a"
      isOwnerOrAdmin
      onRemoveMember={vi.fn()}
      onEditPermissions={change}
    />
  );
  fireEvent.click(screen.getByText('Editar Permisos'));
  fireEvent.change(screen.getByRole('combobox'), { target: { value: 'admin' } });
  await waitFor(() => expect(change).toHaveBeenCalledWith('b', 'admin'));
  expect(screen.getByText('Miembro')).toBeVisible();
});

it('cancelar una nota de grupo escrita pregunta antes de borrarla', async () => {
  const confirm = vi
    .spyOn(confirmDialogs, 'confirmDialog')
    .mockResolvedValueOnce(false)
    .mockResolvedValueOnce(true);
  const setNewNote = vi.fn();
  render(
    <CreateGroupNoteForm
      newNote={{ title: '', content: 'Texto' }}
      isLoading={false}
      setNewNote={setNewNote}
      handleCreateNote={vi.fn()}
      autoResizeTextarea={vi.fn()}
    />
  );
  fireEvent.click(screen.getByPlaceholderText('Añade una nota...'));
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
  });
  expect(setNewNote).not.toHaveBeenCalled();
  expect(screen.getByDisplayValue('Texto')).toBeVisible();
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
  });
  expect(setNewNote).toHaveBeenCalledOnce();
  confirm.mockRestore();
});

it('espera para cerrar y una respuesta de otra sesión conserva el texto', async () => {
  let answer!: (value: boolean) => void;
  const confirm = vi.spyOn(confirmDialogs, 'confirmDialog').mockImplementation(
    () =>
      new Promise(resolve => {
        answer = resolve;
      })
  );
  const setNewNote = vi.fn();
  render(
    <CreateGroupNoteForm
      newNote={{ title: '', content: 'Texto' }}
      isLoading={false}
      setNewNote={setNewNote}
      handleCreateNote={vi.fn()}
      autoResizeTextarea={vi.fn()}
    />
  );
  fireEvent.click(screen.getByPlaceholderText('Añade una nota...'));
  fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
  expect(screen.getByDisplayValue('Texto')).toBeVisible();
  expect(setNewNote).not.toHaveBeenCalled();
  await act(async () => {
    tokenStore.clear();
    answer(true);
  });
  expect(screen.getByDisplayValue('Texto')).toBeVisible();
  expect(setNewNote).not.toHaveBeenCalled();
  confirm.mockRestore();
});

it.each(['Escape', 'Cancelar'])(
  'descartar con %s deja el formulario cerrado y el cursor en el título',
  async way => {
    const Form = () => {
      const [note, setNote] = React.useState({ title: 'Borrador', content: 'Texto' });
      return (
        <>
          <CreateGroupNoteForm
            newNote={note}
            isLoading={false}
            setNewNote={setNote}
            handleCreateNote={vi.fn()}
            autoResizeTextarea={vi.fn()}
          />
          <ConfirmHost />
        </>
      );
    };
    render(<Form />);
    const title = screen.getByPlaceholderText('Añade una nota...');
    act(() => title.focus());
    if (way === 'Escape') fireEvent.keyDown(title, { key: 'Escape' });
    else fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: /Descartar/ }));
    await waitFor(() => expect(title).toHaveValue(''));
    expect(screen.queryByRole('button', { name: 'Cancelar' })).toBeNull();
    expect(title).toHaveFocus();
  }
);
