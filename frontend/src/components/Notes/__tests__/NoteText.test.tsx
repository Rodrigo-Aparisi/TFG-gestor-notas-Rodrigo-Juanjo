import { createRef, useState } from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import {
  noteCursor,
  noteText,
  noteValue,
  pressInNote,
  selectInNote,
  typeInNote,
} from '../../../__tests__/noteText';
import { NoteText, NoteTextHandle } from '../NoteText';

const show = (first: string, readOnly = false) => {
  const onChange = vi.fn();
  const handle = createRef<NoteTextHandle>();
  let fromServer: (value: string) => void = () => undefined;
  const Page = () => {
    const [value, setValue] = useState(first);
    fromServer = setValue;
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
      />
    );
  };
  const { container } = render(<Page />);
  const receive = (value: string) => act(() => fromServer(value));
  return { onChange, handle: () => handle.current!, receive, container };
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

it('si se pierde el permiso con la nota abierta, las casillas dejan de poder tocarse', () => {
  const props = { value: '- [ ] pan', onChange: vi.fn(), onBlur: vi.fn(), autofocus: false };
  const { rerender } = render(<NoteText {...props} readOnly={false} />);
  expect(screen.getByRole('checkbox', { name: 'pan' })).toBeEnabled();
  rerender(<NoteText {...props} readOnly />);
  expect(screen.getByRole('checkbox', { name: 'pan' })).toBeDisabled();
});
