import * as confirmDialogs from '../../utils/confirmDialog';
import React from 'react';
import { act, renderHook, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, expect, it, vi } from 'vitest';
import toast from 'react-hot-toast';
import api, { noteService } from '../../services/api';
import { useGroups } from '../useNoteGroups';
import { useNotes } from '../useNotes';
import { useUserGroups } from '../useUserGroups';
import { ownershipMessage } from '../../services/groupOwnership';
import { invitationMessage } from '../../services/groupInvitations';

vi.mock('react-hot-toast', () => ({ default: { success: vi.fn(), error: vi.fn() } }));
vi.mock('../../services/api', () => ({
  default: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() },
  noteService: {
    getGroups: vi.fn(),
    createGroup: vi.fn(),
    updateGroup: vi.fn(),
    deleteGroup: vi.fn(),
    reorderGroups: vi.fn(),
    getTrashNotes: vi.fn(),
    getNotes: vi.fn(),
    createNote: vi.fn(),
    deleteNote: vi.fn(),
    restoreNote: vi.fn(),
    emptyTrash: vi.fn(),
    togglePin: vi.fn(),
  },
}));

const reason = 'Demasiadas peticiones. Espera un minuto.';
const limited = { response: { status: 429, data: { error: { message: reason, code: 'LIMIT' } } } };
const broken = {
  response: { status: 500, data: { error: { message: 'Error interno', code: 'INTERNAL_ERROR' } } },
};
const wrapper = ({ children }: { children: React.ReactNode }) => (
  <MemoryRouter>{children}</MemoryRouter>
);
const click = { stopPropagation: () => {} } as React.MouseEvent;
const shared = {
  id: 'g',
  name: 'Equipo',
  is_owner: true,
  members: [{ id: 'm', user_id: 'u', username: 'Ana', role: 'owner' }],
};
const note = { id: 'n', title: 'Compra', content: '', is_pinned: false };

beforeEach(() => {
  vi.mocked(toast.error).mockClear();
  vi.mocked(toast.success).mockClear();
  vi.spyOn(confirmDialogs, 'confirmDialog').mockResolvedValue(true);
  vi.mocked(noteService.getGroups).mockResolvedValue({
    groups: ['1', '2'].map(id => ({ id, name: id, color: '#f1c40f', note_ids: [] })),
  } as never);
  vi.mocked(noteService.getNotes).mockResolvedValue({ notes: [note] } as never);
  vi.mocked(noteService.getTrashNotes).mockResolvedValue({ notes: [note] } as never);
  vi.mocked(api.get).mockImplementation(async url => ({
    data: url === '/user-groups' ? { groups: [shared] } : { notes: [note] },
  }));
});

type Personal = ReturnType<typeof useGroups>;
const personal: [string, keyof typeof noteService, string, (h: Personal) => Promise<unknown>][] = [
  ['crear', 'createGroup', 'Error al crear el grupo', h => h.handleCreateGroup([])],
  [
    'editar',
    'updateGroup',
    'Error al actualizar el grupo',
    h => h.handleUpdateGroup('1', { name: 'A', color: '#fff' }),
  ],
  [
    'ordenar',
    'reorderGroups',
    'Error al reordenar los grupos',
    h => h.handleMoveGroup('1', 'down'),
  ],
  ['borrar', 'deleteGroup', 'Error al eliminar el grupo', h => h.handleDeleteGroup('1')],
];
it.each(personal)('grupo personal: %s dice el motivo del fallo', async (_n, call, text, run) => {
  const { result } = renderHook(() => useGroups(), { wrapper });
  await waitFor(() => expect(result.current.groups).toHaveLength(3));
  act(() => result.current.setNoteNewGroup({ name: 'Casa', color: '#f1c40f' }));
  for (const [failure, expected] of [
    [limited, reason],
    [broken, text],
  ] as const) {
    vi.mocked(noteService[call] as () => Promise<unknown>).mockRejectedValueOnce(failure);
    await act(async () => {
      await run(result.current);
    });
    expect(toast.error).toHaveBeenLastCalledWith(expected);
  }
});

it('un grupo personal no se puede guardar sin nombre', async () => {
  const { result } = renderHook(() => useGroups(), { wrapper });
  await waitFor(() => expect(result.current.groups).toHaveLength(3));
  vi.mocked(noteService.updateGroup).mockClear();
  await act(async () => {
    await result.current.handleUpdateGroup('1', { name: '  ', color: '#fff' });
  });
  expect(noteService.updateGroup).not.toHaveBeenCalled();
  expect(toast.error).toHaveBeenLastCalledWith('El nombre del grupo es requerido');
});

type Own = ReturnType<typeof useNotes>;
const own: [string, keyof typeof noteService, string, (h: Own) => Promise<unknown>][] = [
  ['crear', 'createNote', 'Error al crear la nota', h => h.handleCreateNote()],
  ['borrar', 'deleteNote', 'Error al procesar la nota', h => h.handleDeleteNote('n')],
  ['restaurar', 'restoreNote', 'Error al restaurar la nota', h => h.handleRestoreNote('n')],
  ['vaciar', 'emptyTrash', 'Error al vaciar la papelera', h => h.handleEmptyTrash()],
  ['fijar', 'togglePin', 'Error al actualizar la nota', h => h.handleTogglePin('n', click)],
];
it.each(own)('nota propia: %s dice el motivo del fallo', async (_n, call, text, run) => {
  const { result } = renderHook(() => useNotes(), { wrapper });
  act(() => result.current.setNewNote({ title: 'Compra', content: '', images: [] }));
  for (const [failure, expected] of [
    [limited, reason],
    [broken, text],
  ] as const) {
    vi.mocked(noteService[call] as () => Promise<unknown>).mockRejectedValueOnce(failure);
    await act(async () => {
      await run(result.current);
    });
    expect(toast.error).toHaveBeenLastCalledWith(expected);
  }
});

type Team = ReturnType<typeof useUserGroups>;
const team: [string, 'post' | 'delete', string, (h: Team) => Promise<unknown>][] = [
  ['crear', 'post', 'Error al crear el grupo', h => h.createGroup()],
  [
    'quitar a alguien',
    'delete',
    'Error al eliminar miembro del grupo',
    h => h.removeGroupMember('g', 'u'),
  ],
  ['crear nota', 'post', 'Error al crear la nota en el grupo', h => h.createGroupNote()],
  ['borrar nota', 'delete', 'Error al eliminar la nota del grupo', h => h.deleteGroupNote('n')],
];
async function openTeam() {
  const hook = renderHook(() => useUserGroups());
  await waitFor(() => expect(hook.result.current.userGroups).toHaveLength(1));
  await act(async () => {
    await hook.result.current.selectGroup('g');
  });
  act(() => {
    hook.result.current.setUserNewGroup({ name: 'Equipo', description: '' });
    hook.result.current.setNewNote({ title: 'Compra', content: '' });
  });
  return hook.result;
}
it.each(team)('grupo compartido: %s dice el motivo del fallo', async (_n, verb, text, run) => {
  const result = await openTeam();
  for (const [failure, expected] of [
    [limited, reason],
    [broken, text],
  ] as const) {
    vi.mocked(api[verb]).mockRejectedValueOnce(failure);
    await act(async () => {
      await run(result.current);
    });
    expect(toast.error).toHaveBeenLastCalledWith(expected);
  }
});

it('fijar una nota del grupo dice si queda fijada o no', async () => {
  const result = await openTeam();
  for (const [pinned, text] of [
    [true, 'Nota fijada'],
    [false, 'Nota desfijada'],
  ] as const) {
    vi.mocked(api.patch).mockResolvedValueOnce({ data: { note: { ...note, is_pinned: pinned } } });
    await act(async () => {
      await result.current.togglePinGroupNote('g', 'n');
    });
    expect(toast.success).toHaveBeenLastCalledWith(text);
    expect(result.current.groupNotes[0].is_pinned).toBe(pinned);
  }
});

it('abrir un grupo al que ya no perteneces lo dice', async () => {
  const result = await openTeam();
  await act(async () => {
    await result.current.selectGroup('otro');
  });
  expect(toast.error).toHaveBeenLastCalledWith('Este grupo no existe o ya no formas parte de él');
});

it.each([
  ['propiedad', ownershipMessage],
  ['invitación', invitationMessage],
])('el aviso de %s da la razón del servidor y nunca un error interno', (_name, message) => {
  expect(message(limited)).toBe(reason);
  expect(message(broken)).toMatch(/^No se pudo completar/);
  expect(message(new Error('SEÑUELO'))).toMatch(/^No se pudo completar/);
});

it('borrar un grupo personal avisa de que las notas se conservan', async () => {
  const { result } = renderHook(() => useGroups(), { wrapper });
  await waitFor(() => expect(result.current.groups).toHaveLength(3));
  vi.mocked(confirmDialogs.confirmDialog).mockResolvedValue(false);
  await act(async () => {
    await result.current.handleDeleteGroup('1');
  });
  expect(confirmDialogs.confirmDialog).toHaveBeenLastCalledWith(
    expect.objectContaining({
      message: '¿Eliminar este grupo? Sus notas no se borran: siguen en Notas.',
    })
  );
});

it('no elimina un grupo si la selección cambia durante la pregunta', async () => {
  const { result } = renderHook(() => useGroups(), { wrapper });
  await waitFor(() => expect(result.current.groups).toHaveLength(3));
  let answer!: (value: boolean) => void;
  vi.mocked(confirmDialogs.confirmDialog).mockImplementation(
    () =>
      new Promise(resolve => {
        answer = resolve;
      })
  );
  let pending!: Promise<void>;
  act(() => {
    pending = result.current.handleDeleteGroup('1');
  });
  act(() => result.current.handleGroupSelect('2'));
  await act(async () => {
    answer(true);
    await pending;
  });
  expect(noteService.deleteGroup).not.toHaveBeenCalled();
});

it('un grupo compartido recién creado queda abierto y sin notas de otro', async () => {
  const result = await openTeam();
  expect(result.current.groupNotes).toHaveLength(1);
  const created = { ...shared, id: 'nuevo', name: 'Obra' };
  vi.mocked(api.post).mockResolvedValueOnce({ data: { group: created } });
  await act(async () => {
    await result.current.createGroup();
  });
  expect(result.current.selectedGroup?.id).toBe('nuevo');
  expect(result.current.groupNotes).toEqual([]);
});

const image = (id: string) => ({ id, url: `/media/${id}` }) as never;
const kept = 'Nota creada. Lo que has escrito después sigue en la caja.';
const drafts = [
  [
    'nota personal',
    async () => {
      const { result } = renderHook(() => useNotes(), { wrapper });
      await waitFor(() => expect(result.current.notes).toHaveLength(1));
      return result;
    },
    vi.mocked(noteService.createNote),
    { note },
    (hook: ReturnType<typeof useNotes>) => hook.handleCreateNote(),
  ],
  [
    'nota de grupo',
    openTeam,
    vi.mocked(api.post),
    { data: { note } },
    (hook: ReturnType<typeof useUserGroups>) => hook.createGroupNote(),
  ],
] as const;

it.each(drafts)(
  '%s: lo escrito mientras se crea sigue en la caja, sin lo que ya se envió',
  async (_name, open, send, reply, create) => {
    const result = await open();
    const sent = { title: 'Compra', content: '', images: ['/media/a'], attachments: [image('a')] };
    act(() => result.current.setNewNote(sent));
    let resolve!: (value: never) => void;
    send.mockReturnValueOnce(new Promise(yes => (resolve = yes)) as never);
    let created!: Promise<boolean>;
    act(() => {
      created = create(result.current as never);
    });
    act(() =>
      result.current.setNewNote({
        ...sent,
        content: 'y pan',
        images: ['/media/a', '/media/b'],
        attachments: [image('a'), image('b')],
      })
    );
    await act(async () => resolve(reply as never));

    expect(await created).toBe(false);
    expect(result.current.newNote).toEqual({
      title: 'Compra',
      content: 'y pan',
      images: ['/media/b'],
      attachments: [image('b')],
    });
    expect(toast.success).toHaveBeenLastCalledWith(kept);
  }
);

it.each(drafts)(
  '%s: si no se ha tocado, la caja queda vacía',
  async (_n, open, send, reply, create) => {
    const result = await open();
    act(() => result.current.setNewNote({ title: 'Compra', content: '', images: [] }));
    send.mockResolvedValueOnce(reply as never);
    let created: boolean | undefined;
    await act(async () => {
      created = await create(result.current as never);
    });
    expect(created).toBe(true);
    expect(result.current.newNote).toMatchObject({ title: '', content: '' });
  }
);
