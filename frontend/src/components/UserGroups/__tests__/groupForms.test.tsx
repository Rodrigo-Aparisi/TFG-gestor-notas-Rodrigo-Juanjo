import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { it, expect, vi } from 'vitest';
import CreateGroupNoteForm from '../CreateGroupNoteForm';
import GroupOfMembersList from '../GroupOfMembersList';
import { GroupMember } from '../../../types';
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

it('cancelar una nota de grupo escrita pregunta antes de borrarla', () => {
  const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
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
  expect(setNewNote).not.toHaveBeenCalled();
  expect(screen.getByDisplayValue('Texto')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
  expect(setNewNote).toHaveBeenCalledOnce();
  confirm.mockRestore();
});
