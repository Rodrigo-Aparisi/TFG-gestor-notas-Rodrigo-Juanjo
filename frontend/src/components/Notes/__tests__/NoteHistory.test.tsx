import React, { useState } from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useNoteDrafts } from '../../../hooks/useNoteDrafts';
import { DraftNote, draftStore, SaveNote } from '../../../services/draftStore';
import { noteHistory, NoteVersion } from '../../../services/noteHistory';
import { undoToast } from '../../../services/undoToast';
import { NoteConflictError } from '../../../utils/apiError';
import { NoteEditor } from '../NoteEditor';

import { noteText, noteValue, writeNote } from '../../../__tests__/noteText';
const toastError = vi.hoisted(() => vi.fn());
vi.mock('react-hot-toast', () => ({ default: { error: toastError } }));
vi.mock('../../../services/undoToast', () => ({ undoToast: vi.fn() }));
vi.mock('../../../services/noteHistory', () => ({
  noteHistory: { list: vi.fn(), read: vi.fn(), restore: vi.fn() },
}));

const first = { id: 'n1', title: 'Compra', content: 'Pan y leche', version: 4 };
const version = (id: string, more: Partial<NoteVersion> = {}): NoteVersion => ({
  id,
  origin: 'edit',
  author: 'Ana',
  restoredFrom: null,
  savedAt: '2026-12-20T09:15:00.000Z',
  ...more,
});
const texts: Record<string, string> = { '3': 'Pan y leche', '2': 'Pan y huevos', '1': 'Pan' };
const list = {
  version: 4,
  versions: [version('3'), version('2'), version('1', { origin: 'start', author: null })],
};

const Page = ({ save, me }: { save: SaveNote<DraftNote>; me?: string }) => {
  const drafts = useNoteDrafts<DraftNote>(save);
  const [note, setNote] = useState<DraftNote>(first);
  return (
    <NoteEditor
      note={note}
      drafts={drafts}
      closing={{ hasImages: () => false, trash: vi.fn() }}
      onClose={vi.fn()}
      onOpenLink={vi.fn()}
      history={{ path: 'notes/n1', onNote: setNote, me }}
    />
  );
};
const saved = () =>
  vi.fn<SaveNote<DraftNote>>(async (id, fields, from) => ({
    ...first,
    ...fields,
    id,
    version: (from ?? 0) + 1,
  }));
const panel = () => screen.getByRole('group', { name: 'Historial de la nota' });
const open = async () => {
  await userEvent.click(screen.getByRole('button', { name: 'Historial' }));
  await screen.findByRole('group', { name: 'Historial de la nota' });
};
const choose = async (id: string) => {
  await waitFor(() => expect(panel().querySelector(`[data-version="${id}"]`)).not.toBeNull());
  await userEvent.click(panel().querySelector(`[data-version="${id}"]`)!);
};
const recover = () => screen.findByRole('button', { name: 'Recuperar esta versión' });

beforeEach(() => {
  vi.clearAllMocks();
  draftStore.clear();
  draftStore.activate('cuenta');
  vi.mocked(noteHistory.list).mockResolvedValue(list);
  vi.mocked(noteHistory.read).mockImplementation(async (_path, id) => ({
    version: {
      ...list.versions.find(other => other.id === id)!,
      title: 'Compra',
      content: texts[id]!,
    },
    previous: id === '1' ? null : { title: 'Compra', content: texts[Number(id) - 1]! },
  }));
});

describe('ver el historial', () => {
  it('guarda antes lo que se estaba escribiendo y al volver sigue el mismo editor', async () => {
    const order: string[] = [];
    const save = saved();
    save.mockImplementationOnce(async (id, fields) => {
      order.push('guardar');
      return { ...first, ...fields, id, version: 5 };
    });
    vi.mocked(noteHistory.list).mockImplementation(async () => {
      order.push('historial');
      return list;
    });
    render(<Page save={save} />);
    const before = noteText();
    writeNote('Pan y café');
    await open();
    await waitFor(() => expect(order).toEqual(['guardar', 'historial']));
    expect(before).not.toBeVisible();
    await userEvent.keyboard('{Escape}');
    expect(noteText()).toBe(before);
    expect(noteValue()).toBe('Pan y café');
    expect(screen.getByRole('button', { name: 'Historial' })).toHaveFocus();
  });

  it('enseña qué cambió en cada versión y cómo quedó', async () => {
    render(<Page save={saved()} />);
    await open();
    await choose('2');
    const body = screen.getByRole('region', { name: 'Texto de la versión' });
    await waitFor(() => expect(body.querySelector('ins')).toHaveTextContent('y huevos'));
    await userEvent.click(screen.getByRole('button', { name: 'Cómo quedó' }));
    expect(body.querySelector('ins')).toBeNull();
    expect(body).toHaveTextContent('Pan y huevos');
    await choose('1');
    expect(await screen.findByText(/Es la primera versión guardada/)).toBeInTheDocument();
    expect(within(panel()).getByText('Como estaba al empezar el historial')).toBeInTheDocument();
  });

  it('una imagen del texto se nombra, sin enseñar su marca', async () => {
    const image = '![[img:22222222-2222-4222-8222-222222222222]]';
    vi.mocked(noteHistory.read).mockResolvedValue({
      version: { ...version('2'), title: 'Compra', content: `Pan ${image}` },
      previous: { title: 'Compra', content: 'Pan' },
    });
    render(<Page save={saved()} />);
    await open();
    await choose('2');
    const body = screen.getByRole('region', { name: 'Texto de la versión' });
    await waitFor(() => expect(body).toHaveTextContent('Pan (imagen)'));
    expect(body).not.toHaveTextContent('img:');
  });

  it('dice qué persona propuso una versión, también si ya no tiene cuenta', async () => {
    const versions = [
      version('2', { origin: 'proposal', proposedBy: 'Marta', byLevel: false }),
      version('1', { origin: 'proposal', proposedBy: 'Cuenta eliminada', byLevel: false }),
    ];
    vi.mocked(noteHistory.list).mockResolvedValue({ version: 3, versions });
    render(<Page save={saved()} />);
    await open();
    expect(await screen.findByText('Propuesta de Marta, la aceptaste tú')).toBeInTheDocument();
    expect(
      screen.getByText('Propuesta de una cuenta eliminada, la aceptaste tú')
    ).toBeInTheDocument();
  });

  it('en un grupo dice quién aceptó la propuesta, si no fue quien mira', async () => {
    const by = { origin: 'proposal', proposedBy: 'Marta', byLevel: false } as const;
    const versions = [
      version('3', { ...by, author: 'Bea' }),
      version('2', { ...by, author: 'Ana' }),
      version('1', { ...by, author: 'Cuenta eliminada' }),
    ];
    vi.mocked(noteHistory.list).mockResolvedValue({ version: 4, versions });
    render(<Page save={saved()} me="Ana" />);
    await open();
    expect(await screen.findByText('Propuesta de Marta, la aceptó Bea')).toBeInTheDocument();
    expect(screen.getByText('Propuesta de Marta, la aceptaste tú')).toBeInTheDocument();
    expect(
      screen.getByText('Propuesta de Marta, la aceptó una cuenta eliminada')
    ).toBeInTheDocument();
  });

  it('dice qué escribió un asistente y si la persona lo aceptó', async () => {
    const versions = [
      version('3', { origin: 'proposal', proposedBy: 'Claude', byLevel: true }),
      version('2', { origin: 'proposal', proposedBy: 'Claude', byLevel: false }),
      version('1', { origin: 'proposal', proposedBy: null, byLevel: false }),
    ];
    vi.mocked(noteHistory.list).mockResolvedValue({ version: 4, versions });
    render(<Page save={saved()} />);
    await open();
    expect(await screen.findByText('La escribió Claude')).toBeInTheDocument();
    expect(screen.getByText('Propuesta de Claude, la aceptaste tú')).toBeInTheDocument();
    expect(screen.getByText('Propuesta de un asistente, la aceptaste tú')).toBeInTheDocument();
  });

  it('la de ahora no se puede recuperar', async () => {
    render(<Page save={saved()} />);
    await open();
    await screen.findByText(/Se compara con la versión anterior/);
    expect(screen.queryByRole('button', { name: 'Recuperar esta versión' })).toBeNull();
  });

  it('si no carga, lo dice y se puede reintentar', async () => {
    vi.mocked(noteHistory.list).mockRejectedValueOnce(new Error('sin red'));
    render(<Page save={saved()} />);
    await open();
    await userEvent.click(await screen.findByRole('button', { name: 'Reintentar' }));
    await choose('2');
    expect(await recover()).toBeEnabled();
  });
});

describe('recuperar una versión', () => {
  it('vuelve al editor con ese texto, y deshacer trae el que había', async () => {
    vi.mocked(noteHistory.restore)
      .mockResolvedValueOnce({
        note: { ...first, content: 'Pan y huevos', version: 5 },
        replaced: '3',
      })
      .mockResolvedValueOnce({ note: { ...first, version: 6 }, replaced: '4' });
    const save = saved();
    render(<Page save={save} />);
    await open();
    await choose('2');
    await userEvent.click(await recover());
    await waitFor(() => expect(noteText()).toBeVisible());
    expect(noteHistory.restore).toHaveBeenCalledWith('notes/n1', '2', 4);
    expect(noteValue()).toBe('Pan y huevos');

    await vi.mocked(undoToast).mock.calls[0]![0].undo();
    expect(noteHistory.restore).toHaveBeenLastCalledWith('notes/n1', '3', 5);
    await waitFor(() => expect(noteValue()).toBe('Pan y leche'));

    // Lo siguiente que se escribe parte del guardado de deshacer, no del que había al abrir.
    writeNote('Pan, leche y té');
    fireEvent.blur(noteText());
    await waitFor(() => expect(save).toHaveBeenCalledWith('n1', expect.anything(), 6));
  });

  it('si la nota cambió mientras tanto no pisa nada: enseña la nueva y recarga la lista', async () => {
    vi.mocked(noteHistory.restore).mockRejectedValueOnce(
      new NoteConflictError({ ...first, content: 'De otra persona', version: 7 }, 'Conflicto')
    );
    render(<Page save={saved()} />);
    await open();
    await choose('2');
    await userEvent.click(await recover());
    await waitFor(() => expect(toastError).toHaveBeenCalledWith(expect.stringMatching(/cambiado/)));
    await waitFor(() => expect(noteHistory.list).toHaveBeenCalledTimes(2));
    expect(panel()).toBeInTheDocument();
    expect(noteValue()).toBe('De otra persona');
    expect(undoToast).not.toHaveBeenCalled();
  });

  it('si se cierra antes de la respuesta, no cierra el historial abierto después', async () => {
    let answer!: () => void;
    vi.mocked(noteHistory.restore).mockImplementationOnce(
      () =>
        new Promise(done => {
          answer = () =>
            done({ note: { ...first, content: 'Pan y huevos', version: 5 }, replaced: '3' });
        })
    );
    render(<Page save={saved()} />);
    await open();
    await choose('2');
    await userEvent.click(await recover());
    await userEvent.click(screen.getByRole('button', { name: 'Volver a la nota' }));
    await waitFor(() => expect(noteText()).toBeVisible());
    await open();
    await act(async () => answer());
    expect(undoToast).toHaveBeenCalledTimes(1);
    expect(panel()).toBeInTheDocument();
    expect(noteValue()).toBe('Pan y huevos');
  });

  it('con texto sin guardar no deja recuperar', async () => {
    render(<Page save={vi.fn().mockRejectedValue(new Error('sin red'))} />);
    writeNote('Pan y café');
    await open();
    await choose('2');
    expect(await recover()).toBeDisabled();
    expect(screen.getByText(/Tienes texto sin guardar/)).toBeInTheDocument();
  });
});
