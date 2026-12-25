import { act, render } from '@testing-library/react';
import { expect, it } from 'vitest';
import { people } from '../../services/people';
import { FormattedText } from '../FormattedText';

it('se lee con formato, sin marcas y sin interpretar HTML', () => {
  const { container } = render(
    <FormattedText text={'# Viaje\n- **Tren** <img src=x>\n- [x] Hotel'} />
  );
  expect(container.querySelectorAll('strong')).toHaveLength(2);
  expect(container.querySelector('img')).toBeNull();
  expect(container.textContent).not.toMatch(/[#[\]]|\*\*/);
  expect(container.textContent).toContain('• Tren <img src=x>');
});

it('una persona se lee por su nombre de ahora, con el día, y en gris si ya no está', () => {
  const ana = '11111111-1111-4111-8111-111111111111';
  const { container } = render(<FormattedText text={`- [ ] Pan [[@${ana}|2020-02-03]]`} />);
  const person = () => container.querySelector('.note-person')!;
  expect(person().textContent).toBe('@alguien, lun 3 feb 2020');
  expect(person().className).toContain('unknown');
  act(() => people.set([{ id: ana, name: 'ana' }]));
  expect(person().textContent).toBe('@ana, lun 3 feb 2020');
  expect(person().className).not.toContain('unknown');
  act(() => people.clear());
});
