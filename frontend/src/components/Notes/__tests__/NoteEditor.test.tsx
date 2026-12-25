import React, { useState } from 'react';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useNoteDrafts } from '../../../hooks/useNoteDrafts';
import { DraftNote, draftStore, newNoteId, SaveNote } from '../../../services/draftStore';
import { NoteEditor } from '../NoteEditor';
import { NoteEditorHost } from '../NoteEditorHost';
import {
  noteCursor,
  noteText,
  noteValue,
  pressInNote,
  selectInNote,
  typeInNote,
  writeNote,
} from '../../../__tests__/noteText';

vi.mock('../../PrivateImage', () => ({
  PrivateImage: ({ src, alt }: { src: string; alt: string }) => <img src={src} alt={alt} />,
}));

const note = { id: 'n1', title: 'Compra', content: 'Pan', version: 1 };
const closing = { hasImages: () => false, trash: vi.fn().mockResolvedValue(undefined) };

const Page = ({
  save,
  first = note,
  readOnly = false,
  open: initial = true,
  images,
  onDeleteImage,
  members,
}: {
  save: SaveNote<DraftNote>;
  first?: DraftNote;
  readOnly?: boolean;
  open?: boolean;
  images?: { id: string; url: string }[];
  onDeleteImage?: (id: string) => void;
  members?: { user_id: string; username: string }[];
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
            images={images}
            onDeleteImage={onDeleteImage}
            members={members}
            onClose={() => setOpen(false)}
            onOpenLink={vi.fn()}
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
    writeNote('Pan y');
    await act(() => vi.advanceTimersByTimeAsync(500));
    writeNote('Pan y leche');
    await act(() => vi.advanceTimersByTimeAsync(500));
    expect(save).not.toHaveBeenCalled();
    await act(() => vi.advanceTimersByTimeAsync(500));
    expect(save).toHaveBeenCalledTimes(1);
    expect(save.mock.calls[0]![1]).toMatchObject({ content: 'Pan y leche' });
    expect(screen.getByText('Guardado')).toBeInTheDocument();
  });

  it.each([
    [
      'pasar a segundo plano',
      () => {
        vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
        document.dispatchEvent(new Event('visibilitychange'));
      },
    ],
    ['cerrar la página', () => window.dispatchEvent(new Event('pagehide'))],
  ])('al %s guarda sin esperar', async (_, leave) => {
    vi.useFakeTimers();
    const save = saved();
    render(<Page save={save} />);
    writeNote('Pan y');
    await act(async () => leave());
    expect(save).toHaveBeenCalledTimes(1);
    expect(save.mock.calls[0]![1]).toMatchObject({ content: 'Pan y' });
    await act(() => vi.advanceTimersByTimeAsync(2000));
    expect(save).toHaveBeenCalledTimes(1);
    vi.restoreAllMocks();
  });

  it('Enter en el título pasa al texto', async () => {
    render(<Page save={saved()} />);
    await userEvent.type(title(), '{Enter}');
    expect(noteText()).toHaveFocus();
    expect(title()).toHaveValue('Compra');
  });

  it('sigue la lista y deja el cursor donde toca', async () => {
    render(<Page save={saved()} first={{ ...note, content: '' }} />);
    typeInNote('- pan');
    pressInNote('Enter');
    typeInNote('leche');
    expect(noteValue()).toBe('- pan\n- leche');
    selectInNote(5);
    pressInNote('Enter');
    expect(noteValue()).toBe('- pan\n- \n- leche');
    expect(noteCursor()).toBe(8);
  });

  it('los botones ponen y quitan la lista sin perder el sitio', async () => {
    render(<Page save={saved()} />);
    await userEvent.click(screen.getByLabelText('Lista numerada'));
    expect(noteValue()).toBe('1. Pan');
    expect(noteText()).toHaveFocus();
    await userEvent.click(screen.getByLabelText('Lista numerada'));
    expect(noteValue()).toBe('Pan');
  });

  it('sin permiso solo se lee', async () => {
    const save = saved();
    render(<Page save={save} readOnly />);
    expect(noteText()).toHaveAttribute('aria-readonly', 'true');
    expect(noteText()).toHaveAttribute('contenteditable', 'false');
    expect(title()).toHaveAttribute('readonly');
    expect(screen.queryByLabelText('Lista numerada')).toBeNull();
    noteText().focus();
    pressInNote('Enter');
    expect(noteValue()).toBe('Pan');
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
      expect(noteText()).toHaveFocus();
      typeInNote('!');
      await userEvent.keyboard(keys);
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(save).toHaveBeenCalledTimes(1);
      expect(save.mock.calls[0]![1]).toMatchObject({ content: 'Pan!' });
      expect(screen.getByText('Tarjeta')).toHaveFocus();
    }
  );

  it('con el dedo, abrir una nota no saca el teclado; una nueva sí', () => {
    vi.stubGlobal('matchMedia', () => ({
      matches: true,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));
    const { unmount } = render(<Page save={saved()} />);
    expect(noteText()).not.toHaveFocus();
    expect(screen.getByRole('dialog')).toContainElement(document.activeElement as HTMLElement);
    unmount();
    render(<Page save={saved()} first={{ id: newNoteId(), title: '', content: '' }} />);
    expect(noteText()).toHaveFocus();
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
    typeInNote('Llamar a Ana');
    await userEvent.click(screen.getByLabelText('Cerrar nota'));
    expect(save).toHaveBeenCalledTimes(1);
    expect(save.mock.calls[0]![1]).toMatchObject({ content: 'Llamar a Ana' });
  });

  it('si falla al guardar, el texto sigue ahí al volver a abrirla', async () => {
    const save = vi.fn<SaveNote<DraftNote>>().mockRejectedValue(new Error('Sin conexión'));
    render(<Page save={save} />);
    typeInNote(' y leche');
    await userEvent.keyboard('{Escape}');
    expect(draftStore.pending()).toHaveLength(1);
    await userEvent.click(screen.getByText('Tarjeta'));
    expect(noteValue()).toBe('Pan y leche');
    expect(screen.getByRole('alert')).toBeInTheDocument();
  });
});

it('debajo del texto solo van las imágenes que no tienen sitio en él', async () => {
  const id = (n: number) => `${n}`.repeat(8) + '-1111-4111-8111-111111111111';
  const images = [1, 2].map(n => ({ id: id(n), url: `/api/media/notes/x/attachments/${id(n)}` }));
  const onDeleteImage = vi.fn();
  const first = { ...note, content: `Plano ![[img:${id(1)}]]` };
  render(<Page save={saved()} first={first} images={images} onDeleteImage={onDeleteImage} />);
  const below = () => document.querySelectorAll('.note-editor-images img');
  expect(below()).toHaveLength(1);
  await userEvent.click(document.querySelector('.note-editor-images button')!);
  expect(onDeleteImage).toHaveBeenCalledWith(id(2));
  await userEvent.click(screen.getByRole('button', { name: 'Quitar la imagen del texto' }));
  expect(noteValue()).toBe('Plano ');
  expect(below()).toHaveLength(2);
});

describe('decir quién hace una tarea', () => {
  const ana = '11111111-1111-4111-8111-111111111111';
  const luis = '22222222-2222-4222-8222-222222222222';
  const members = [
    { user_id: ana, username: 'ana' },
    { user_id: luis, username: 'luis' },
  ];
  const open = (content: string) =>
    render(<Page save={saved()} first={{ ...note, content }} members={members} />);
  const pick = (name: string) => userEvent.click(screen.getByRole('button', { name }));

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-24T08:05:00Z') });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('con @ en una casilla se elige a la persona y luego el día', async () => {
    open('- [ ] Pan ');
    selectInNote(10);
    typeInNote('@');
    expect(screen.getByRole('dialog', { name: '¿Quién lo hace?' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Nadie' })).toBeNull();
    expect(screen.getByRole('button', { name: 'ana' })).toHaveFocus();
    await pick('luis');
    expect(screen.getByRole('dialog', { name: '¿Para qué día?' })).toBeInTheDocument();
    await pick('Mañana');
    expect(screen.queryByRole('dialog', { name: '¿Para qué día?' })).toBeNull();
    expect(noteValue()).toBe(`- [ ] Pan [[@${luis}|2026-12-25]]`);
  });

  it('el día también se escribe, y lo que no es un día no se puede poner', async () => {
    open('- [ ] Pan');
    selectInNote(9);
    await pick('Asignar a alguien');
    await pick('ana');
    const day = screen.getByLabelText('Otro día');
    await userEvent.type(day, 'cuando sea{Enter}');
    expect(noteValue()).toBe('- [ ] Pan');
    expect(screen.queryByRole('button', { name: /^Poner/ })).toBeNull();
    await userEvent.clear(day);
    await userEvent.type(day, '3 de enero');
    await pick('Poner: Domingo 3 de enero');
    expect(noteValue()).toBe(`- [ ] Pan [[@${ana}|2027-01-03]]`);
  });

  it('cerrar sin elegir deja la @ como un texto más', async () => {
    open('- [ ] Pan ');
    selectInNote(10);
    typeInNote('@');
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name: '¿Quién lo hace?' })).toBeNull();
    expect(noteValue()).toBe('- [ ] Pan @');
  });

  it('la que ya tiene a alguien se puede dejar sin nadie', async () => {
    open(`- [ ] Pan [[@${ana}]]`);
    selectInNote(9);
    await pick('Asignar a alguien');
    await pick('Nadie');
    expect(noteValue()).toBe('- [ ] Pan');
  });

  it('fuera de un grupo no hay a quién pedírselo', () => {
    render(<Page save={saved()} first={{ ...note, content: '- [ ] Pan ' }} />);
    selectInNote(10);
    typeInNote('@');
    expect(screen.queryByRole('dialog', { name: '¿Quién lo hace?' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Asignar a alguien' })).toBeNull();
  });
});
