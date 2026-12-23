import React, { useState } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useNoteDrafts } from '../../../hooks/useNoteDrafts';
import { DraftNote, draftStore, newNoteId, SaveNote } from '../../../services/draftStore';
import { NoteEditor } from '../NoteEditor';
import { NoteEditorHost } from '../NoteEditorHost';

const note = { id: 'n1', title: 'Compra', content: 'Pan', version: 1 };
const closing = { hasImages: () => false, trash: vi.fn().mockResolvedValue(undefined) };

const Page = ({
  save,
  first = note,
  readOnly = false,
  open: initial = true,
}: {
  save: SaveNote<DraftNote>;
  first?: DraftNote;
  readOnly?: boolean;
  open?: boolean;
}) => {
  const drafts = useNoteDrafts<DraftNote>(save);
  const [open, setOpen] = useState(initial);
  return (
    <>
      <article data-note-id="n1">
        <button className="note-open" onClick={() => setOpen(true)}>
          Tarjeta
        </button>
      </article>
      {open && (
        <NoteEditorHost
          variant="window"
          noteId={first.id}
          label="Nota"
          onClose={() => setOpen(false)}
        >
          <NoteEditor
            note={first}
            drafts={drafts}
            closing={closing}
            readOnly={readOnly}
            onClose={() => setOpen(false)}
          />
        </NoteEditorHost>
      )}
    </>
  );
};
const saved = () =>
  vi.fn<SaveNote<DraftNote>>(async (id, fields, version) => ({
    ...note,
    ...fields,
    id: id.startsWith('new:') ? 'real' : id,
    version: (version ?? 0) + 1,
  }));
const text = () => screen.getByLabelText<HTMLTextAreaElement>('Contenido de la nota');
const title = () => screen.getByLabelText<HTMLTextAreaElement>('Título de la nota');

beforeEach(() => {
  draftStore.clear();
  draftStore.activate('cuenta');
  closing.trash.mockClear();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('escribir', () => {
  it('guarda solo cuando se deja de teclear, una vez', async () => {
    vi.useFakeTimers();
    const save = saved();
    render(<Page save={save} />);
    fireEvent.change(text(), { target: { value: 'Pan y' } });
    await act(() => vi.advanceTimersByTimeAsync(500));
    fireEvent.change(text(), { target: { value: 'Pan y leche' } });
    await act(() => vi.advanceTimersByTimeAsync(500));
    expect(save).not.toHaveBeenCalled();
    await act(() => vi.advanceTimersByTimeAsync(500));
    expect(save).toHaveBeenCalledTimes(1);
    expect(save.mock.calls[0]![1]).toMatchObject({ content: 'Pan y leche' });
    expect(screen.getByText('Guardado')).toBeInTheDocument();
  });

  it('Enter en el título pasa al texto', async () => {
    render(<Page save={saved()} />);
    await userEvent.type(title(), '{Enter}');
    expect(text()).toHaveFocus();
    expect(title()).toHaveValue('Compra');
  });

  it('sigue la lista y deja el cursor donde toca', async () => {
    render(<Page save={saved()} first={{ ...note, content: '' }} />);
    await userEvent.type(text(), '- pan{Enter}leche');
    expect(text()).toHaveValue('• pan\n• leche');
    text().setSelectionRange(5, 5);
    fireEvent.keyDown(text(), { key: 'Enter' });
    expect(text()).toHaveValue('• pan\n• \n• leche');
    expect(text().selectionStart).toBe(8);
  });

  it('los botones ponen y quitan la lista sin perder el sitio', async () => {
    render(<Page save={saved()} />);
    await userEvent.click(screen.getByLabelText('Lista numerada'));
    expect(text()).toHaveValue('1. Pan');
    expect(text()).toHaveFocus();
    await userEvent.click(screen.getByLabelText('Lista numerada'));
    expect(text()).toHaveValue('Pan');
  });

  it('sin permiso solo se lee', async () => {
    const save = saved();
    render(<Page save={save} readOnly />);
    expect(text()).toHaveAttribute('readonly');
    expect(title()).toHaveAttribute('readonly');
    expect(screen.queryByLabelText('Lista numerada')).toBeNull();
    await userEvent.type(text(), 'x{Enter}');
    await userEvent.keyboard('{Escape}');
    expect(save).not.toHaveBeenCalled();
  });
});

describe('abrir y cerrar', () => {
  it.each(['{Escape}', '{Control>}{Enter}{/Control}'])(
    '%s guarda, cierra y devuelve el foco a la tarjeta',
    async keys => {
      const save = saved();
      render(<Page save={save} />);
      expect(text()).toHaveFocus();
      await userEvent.type(text(), '!');
      await userEvent.keyboard(keys);
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(save).toHaveBeenCalledTimes(1);
      expect(save.mock.calls[0]![1]).toMatchObject({ content: 'Pan!' });
      expect(screen.getByText('Tarjeta')).toHaveFocus();
    }
  );

  it('con el dedo, abrir una nota no saca el teclado; una nueva sí', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    const { unmount } = render(<Page save={saved()} />);
    expect(text()).not.toHaveFocus();
    expect(screen.getByRole('dialog')).toContainElement(document.activeElement as HTMLElement);
    unmount();
    render(<Page save={saved()} first={{ id: newNoteId(), title: '', content: '' }} />);
    expect(text()).toHaveFocus();
  });

  it('una nota nueva que se cierra vacía no se crea', async () => {
    const save = saved();
    render(<Page save={save} first={{ id: newNoteId(), title: '', content: '' }} />);
    await userEvent.keyboard('{Escape}');
    expect(save).not.toHaveBeenCalled();
    expect(closing.trash).not.toHaveBeenCalled();
  });

  it('una nota nueva sin título se crea al cerrarla enseguida', async () => {
    const save = saved();
    render(<Page save={save} first={{ id: newNoteId(), title: '', content: '' }} />);
    await userEvent.type(text(), 'Llamar a Ana');
    await userEvent.click(screen.getByLabelText('Cerrar nota'));
    expect(save).toHaveBeenCalledTimes(1);
    expect(save.mock.calls[0]![1]).toMatchObject({ content: 'Llamar a Ana' });
  });

  it('si falla al guardar, el texto sigue ahí al volver a abrirla', async () => {
    const save = vi.fn<SaveNote<DraftNote>>().mockRejectedValue(new Error('Sin conexión'));
    render(<Page save={save} />);
    await userEvent.type(text(), ' y leche');
    await userEvent.keyboard('{Escape}');
    expect(draftStore.pending()).toHaveLength(1);
    await userEvent.click(screen.getByText('Tarjeta'));
    expect(text()).toHaveValue('Pan y leche');
    expect(screen.getByRole('alert')).toBeInTheDocument();
  });
});
