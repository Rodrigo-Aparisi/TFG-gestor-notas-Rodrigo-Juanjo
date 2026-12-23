import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import type { Note } from '../../../types';
import { linkTo } from '../../../utils/noteMarkdown';
import { NoteMentions } from '../NoteMentions';

const A = '11111111-1111-4111-8111-111111111111';
const note = (id: string, title: string, content: string) => ({ id, title, content }) as Note;

it('una fila por nota que la cita, con la línea en la que lo hace, y al tocarla se abre', async () => {
  const onOpen = vi.fn();
  render(
    <NoteMentions
      noteId={A}
      onOpen={onOpen}
      notes={[
        note(A, 'Yo', linkTo(A)),
        note('b', 'Viaje', `Maletas\n- **antes** ${linkTo(A)}\n${linkTo(A)}`),
        note('c', 'Otra', 'nada'),
      ]}
    />
  );
  expect(screen.getByRole('heading', { name: 'La citan 1' })).toBeInTheDocument();
  const row = screen.getByRole('button');
  expect(row).toHaveTextContent(/Viaje.*antes/);
  await userEvent.click(row);
  expect(onOpen).toHaveBeenCalledWith('b');
});

it('sin citas no ocupa sitio', () => {
  const { container } = render(<NoteMentions noteId={A} onOpen={vi.fn()} notes={[]} />);
  expect(container).toBeEmptyDOMElement();
});
