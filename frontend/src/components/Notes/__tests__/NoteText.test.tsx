import { createRef, useState } from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { linkNotes } from '../../../services/noteLinkSource';
import { noteLinks } from '../../../services/noteLinks';
import { people } from '../../../services/people';
import type { Note } from '../../../types';
import {
  noteCursor,
  noteText,
  noteValue,
  pressInNote,
  selectInNote,
  typeInNote,
} from '../../../__tests__/noteText';
import { loadMediaImage } from '../../../utils/loadMediaImage';
import { NoteText, NoteTextHandle } from '../NoteText';

vi.mock('../../../utils/loadMediaImage', () => ({ loadMediaImage: vi.fn(async () => true) }));

const show = (first: string, readOnly = false, images: { id: string; url: string }[] = []) => {
  const onChange = vi.fn();
  const onOpenLink = vi.fn();
  const onWantLink = vi.fn();
  const onWantPerson = vi.fn();
  const handle = createRef<NoteTextHandle>();
  let fromServer: (value: string) => void = () => undefined;
  let withImages: (list: typeof images) => void = () => undefined;
  const Page = () => {
    const [value, setValue] = useState(first);
    const [list, setList] = useState(images);
    fromServer = setValue;
    withImages = setList;
    return (
      <NoteText
        ref={handle}
        value={value}
        onChange={next => {
          onChange(next);
          setValue(next);
        }}
        onBlur={vi.fn()}
        readOnly={readOnly}
        autofocus={false}
        images={list}
        onOpenLink={onOpenLink}
        onWantLink={onWantLink}
        onWantPerson={onWantPerson}
      />
    );
  };
  const { container } = render(<Page />);
  const receive = (value: string) => act(() => fromServer(value));
  const attach = (list: typeof images) => act(() => withImages(list));
  return {
    onChange,
    onOpenLink,
    onWantLink,
    onWantPerson,
    handle: () => handle.current!,
    receive,
    attach,
    container,
  };
};

it('enseña el formato sin las marcas y no cambia nada por abrirla', () => {
  const content =
    '# Viaje\n- **Billetes** de tren\n1. Hotel\n- [x] Seguro\ntres * por * dos \\n <b>';
  const { onChange, container } = show(content);
  const lines = [...container.querySelectorAll('.cm-line')].map(line => line.textContent);
  expect(lines).toEqual([
    'Viaje',
    '• Billetes de tren',
    '1. Hotel',
    ' Seguro',
    'tres * por * dos \\n <b>',
  ]);
  expect(container.querySelector('.note-heading-1')).toHaveTextContent('Viaje');
  expect(container.querySelector('strong')).toHaveTextContent('Billetes');
  expect(container.querySelector('b')).toBeNull();
  expect(noteValue()).toBe(content);
  expect(onChange).not.toHaveBeenCalled();
});

it('las marcas vuelven donde está el cursor, para poder corregirlas', async () => {
  const { container, handle } = show('**uno** y **dos**');
  const line = () => container.querySelector('.cm-line')!.textContent;
  act(() => handle().focus());
  selectInNote(3);
  expect(line()).toBe('**uno** y dos');
  act(() => noteText().blur());
  await waitFor(() => expect(line()).toBe('uno y dos'));
});

it('la casilla se marca con un toque sin mover el cursor, y guarda Markdown', () => {
  const { onChange } = show('- [ ] pan\n- [ ] leche');
  selectInNote(2);
  fireEvent.click(screen.getByRole('checkbox', { name: 'leche' }));
  expect(onChange).toHaveBeenLastCalledWith('- [ ] pan\n- [x] leche');
  expect(screen.getByRole('checkbox', { name: 'leche' })).toBeChecked();
  expect(screen.getByRole('checkbox', { name: 'pan' })).not.toBeChecked();
  expect(noteCursor()).toBe(2);
  fireEvent.click(screen.getByRole('checkbox', { name: 'leche' }));
  expect(noteValue()).toBe('- [ ] pan\n- [ ] leche');
});

it('Enter sigue la lista, en un punto vacío la termina, y Retroceso quita la marca', () => {
  show('- [x] pan');
  pressInNote('Enter');
  expect(noteValue()).toBe('- [x] pan\n- [ ] ');
  pressInNote('Enter');
  expect(noteValue()).toBe('- [x] pan\n');
  typeInNote('- ');
  pressInNote('Backspace');
  expect(noteValue()).toBe('- [x] pan\n');
});

it('Ctrl+B pone y quita la negrita, y Ctrl+Z la deshace', () => {
  show('pan y leche');
  selectInNote(0, 3);
  pressInNote('b', { ctrlKey: true });
  expect(noteValue()).toBe('**pan** y leche');
  pressInNote('b', { ctrlKey: true });
  expect(noteValue()).toBe('pan y leche');
  pressInNote('z', { ctrlKey: true });
  expect(noteValue()).toBe('**pan** y leche');
});

it('un texto que llega de fuera se enseña sin mover el cursor ni volver a guardarse', () => {
  const { onChange, receive } = show('uno\ndos');
  selectInNote(2);
  receive('uno\ndos\ntres');
  expect(noteValue()).toBe('uno\ndos\ntres');
  expect(noteCursor()).toBe(2);
  receive('cero\nuno\ndos\ntres');
  expect(noteCursor()).toBe(7);
  expect(onChange).not.toHaveBeenCalled();
});

it('Ctrl+Z deshace lo escrito aquí, no lo que llegó de fuera', () => {
  const { receive } = show('uno');
  typeInNote(' más');
  receive('uno más\nde fuera');
  pressInNote('z', { ctrlKey: true });
  expect(noteValue()).toBe('uno\nde fuera');
  pressInNote('z', { ctrlKey: true });
  expect(noteValue()).toBe('uno\nde fuera');
});

it('sin permiso se lee con formato, pero ni el teclado ni las casillas cambian nada', () => {
  const { onChange } = show('- [ ] pan', true);
  expect(noteText()).toHaveAttribute('tabindex', '0');
  pressInNote('Enter');
  pressInNote('b', { ctrlKey: true });
  expect(screen.getByRole('checkbox', { name: 'pan' })).toBeDisabled();
  expect(noteValue()).toBe('- [ ] pan');
  expect(onChange).not.toHaveBeenCalled();
});

it('una casilla sin texto y un apartado sin nada dicen para qué son, sin entrar en el texto', () => {
  const { container } = show('## Hoy\n- [ ] \n\n## Apuntes\n');
  const hints = () =>
    [...container.querySelectorAll('.note-hint')].map(line => line.getAttribute('data-hint'));
  expect(hints()).toEqual(['Una tarea', 'Escribe aquí']);
  expect(noteValue()).toBe('## Hoy\n- [ ] \n\n## Apuntes\n');
});

it('lo ya escrito y lo que solo se lee no llevan pistas', () => {
  const written = show('## Hoy\n- [ ] pan\n\n## Apuntes\nalgo');
  expect(written.container.querySelector('.note-hint')).toBeNull();
  const spaced = show('## Apuntes\n\n\nalgo más abajo');
  expect(spaced.container.querySelector('.note-hint')).toBeNull();
  const read = show('## Hoy\n- [ ] \n\n## Apuntes\n', true);
  expect(read.container.querySelector('.note-hint')).toBeNull();
});

it('si se pierde el permiso con la nota abierta, las casillas dejan de poder tocarse', () => {
  const props = {
    value: '- [ ] pan',
    onChange: vi.fn(),
    onBlur: vi.fn(),
    autofocus: false,
    onOpenLink: vi.fn(),
  };
  const { rerender } = render(<NoteText {...props} readOnly={false} />);
  expect(screen.getByRole('checkbox', { name: 'pan' })).toBeEnabled();
  rerender(<NoteText {...props} readOnly />);
  expect(screen.getByRole('checkbox', { name: 'pan' })).toBeDisabled();
});

describe('enlaces a otras notas', () => {
  const id = '11111111-1111-4111-8111-111111111111';
  const named = (title: string) => ({ id, title, content: '' }) as Note;
  beforeEach(() => linkNotes([named('Lista de la compra')]));
  afterEach(() => noteLinks.clear());

  it('se leen con el nombre de la nota, se abren al tocarlos y el texto no cambia', async () => {
    const { onOpenLink, onChange, container } = show(`Ver [[${id}]] luego`);
    expect(container.querySelector('.cm-line')).toHaveTextContent('Ver Lista de la compra luego');
    await userEvent.click(screen.getByRole('button', { name: 'Abrir nota: Lista de la compra' }));
    expect(onOpenLink).toHaveBeenCalledWith(id);
    act(() => linkNotes([named('Compra')]));
    expect(screen.getByRole('button', { name: 'Abrir nota: Compra' })).toBeInTheDocument();
    expect(noteValue()).toBe(`Ver [[${id}]] luego`);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('también se abren cuando la nota es solo para leer', async () => {
    const { onOpenLink } = show(`[[${id}]]`, true);
    await userEvent.click(screen.getByRole('button', { name: 'Abrir nota: Lista de la compra' }));
    expect(onOpenLink).toHaveBeenCalledWith(id);
  });

  it('la que está en la papelera se lee, pero no se abre', () => {
    act(() => linkNotes([]));
    const { container } = show(`[[${id}]]`);
    expect(container.querySelector('.note-link.trash')).toHaveTextContent(
      'Lista de la compra (en la papelera)'
    );
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('se enlaza donde está el cursor, y en lugar de los `[[` recién escritos', () => {
    const { handle, onWantLink } = show('Ver ');
    selectInNote(4);
    typeInNote('[');
    expect(onWantLink).not.toHaveBeenCalled();
    typeInNote('[');
    expect(onWantLink).toHaveBeenCalledTimes(1);
    act(() => handle().link(id));
    expect(noteValue()).toBe(`Ver [[${id}]]`);
    expect(noteCursor()).toBe(4 + 40);
    act(() => handle().link(id));
    expect(noteValue()).toBe(`Ver [[${id}]][[${id}]]`);
  });
});

describe('imágenes con sitio en el texto', () => {
  const id = '22222222-2222-4222-8222-222222222222';
  const image = `![[img:${id}]]`;
  const attached = [{ id, url: `/api/media/notes/x/attachments/${id}` }];
  const remove = () => screen.getAllByRole('button', { name: 'Quitar la imagen del texto' });

  it('se ven donde están, y abrir la nota no la cambia', async () => {
    const { container, onChange } = show(`Antes ${image} después`, false, attached);
    const shown = await screen.findByAltText('Imagen');
    expect(vi.mocked(loadMediaImage)).toHaveBeenCalledWith(
      shown,
      attached[0]!.url,
      expect.any(AbortSignal)
    );
    expect(container.querySelector('.cm-line')!.textContent).not.toContain(id);
    expect(noteValue()).toBe(`Antes ${image} después`);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('el botón quita del texto solo esa marca', async () => {
    const { onChange } = show(`a${image}b${image}c`, false, attached);
    await userEvent.click(remove()[1]!);
    expect(onChange).toHaveBeenLastCalledWith(`a${image}bc`);
    expect(remove()).toHaveLength(1);
  });

  it('en solo lectura no hay botón', () => {
    show(image, true, attached);
    expect(screen.getByAltText('Imagen')).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('la que ya no está en la nota se dice, y aparece si vuelve', () => {
    const { attach, onChange } = show(image);
    expect(screen.getByText('Imagen quitada')).toBeInTheDocument();
    attach(attached);
    expect(screen.queryByText('Imagen quitada')).toBeNull();
    expect(screen.getByAltText('Imagen')).toBeInTheDocument();
    expect(onChange).not.toHaveBeenCalled();
  });

  it('si no se puede cargar, lo dice', async () => {
    vi.mocked(loadMediaImage).mockResolvedValueOnce(false);
    show(image, false, attached);
    expect(await screen.findByText('No se ha podido cargar la imagen')).toBeInTheDocument();
    expect(screen.queryByAltText('Imagen')).toBeNull();
  });
});

describe('en una plantilla', () => {
  const part = (template: 'title' | 'content', value: string) => {
    const onChange = vi.fn();
    const handle = createRef<NoteTextHandle>();
    const { container } = render(
      <NoteText
        ref={handle}
        template={template}
        value={value}
        onChange={onChange}
        onBlur={vi.fn()}
        readOnly={false}
        autofocus={false}
        images={[]}
        onOpenLink={vi.fn()}
        onWantLink={vi.fn()}
      />
    );
    return {
      container,
      onChange,
      insert: (text: string) => act(() => handle.current!.insert(text)),
    };
  };

  it('los huecos se ven por su nombre y se ponen donde está el cursor', () => {
    const { container, onChange, insert } = part(
      'content',
      '# Clase\n{{fecha}}, con {{?Con quién}}'
    );
    const holes = () => [...container.querySelectorAll('.note-hole')].map(hole => hole.textContent);
    expect(holes()).toEqual(['Fecha', 'Con quién']);
    expect(onChange).not.toHaveBeenCalled();
    selectInNote(7);
    insert(' {{hora}}');
    expect(onChange).toHaveBeenLastCalledWith('# Clase {{hora}}\n{{fecha}}, con {{?Con quién}}');
    expect(holes()).toEqual(['Hora', 'Fecha', 'Con quién']);
  });

  it('el título es una línea sin formato', () => {
    const { container, onChange } = part('title', '# Con **{{?Con quién}}**');
    expect(container.querySelector('.cm-line')).toHaveTextContent('# Con **Con quién**');
    fireEvent.keyDown(screen.getByLabelText('Título de la nota'), { key: 'Enter', keyCode: 13 });
    expect(container.querySelectorAll('.cm-line')).toHaveLength(1);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('en una nota normal las llaves se quedan como están', () => {
    const { container } = show('{{fecha}}');
    expect(container.querySelector('.cm-line')).toHaveTextContent('{{fecha}}');
  });
});

describe('una persona en una tarea', () => {
  const id = '11111111-1111-4111-8111-111111111111';
  afterEach(() => act(() => people.clear()));

  it('se ve por su nombre, que cambia solo, y la marca no se toca', () => {
    people.set([{ id, name: 'ana' }]);
    const { container, onChange } = show(`- [ ] Pan [[@${id}]]`);
    const person = () => container.querySelector('.note-person')?.textContent;
    expect(person()).toBe('@ana');
    act(() => people.set([{ id, name: 'anabel' }]));
    expect(person()).toBe('@anabel');
    act(() => people.clear());
    expect(person()).toBe('@alguien');
    expect(noteValue()).toBe(`- [ ] Pan [[@${id}]]`);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('al escribir @ en una casilla se pide a quién, y no en un correo ni en otra línea', () => {
    const { onWantPerson, handle } = show('- [ ] Pan \nPan ');
    selectInNote(10);
    typeInNote('a');
    typeInNote('@');
    expect(onWantPerson).not.toHaveBeenCalled();
    typeInNote(' ');
    typeInNote('@');
    expect(onWantPerson).toHaveBeenCalledTimes(1);
    act(() => handle().person(id, '2027-01-02'));
    expect(noteValue()).toBe(`- [ ] Pan a@ [[@${id}|2027-01-02]]\nPan `);
    expect(handle().assigned()).toEqual({ id, due: '2027-01-02' });
    selectInNote(noteValue().length);
    typeInNote('@');
    expect(onWantPerson).toHaveBeenCalledTimes(1);
  });
});
