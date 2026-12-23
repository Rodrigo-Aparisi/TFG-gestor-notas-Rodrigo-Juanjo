import { render } from '@testing-library/react';
import { expect, it } from 'vitest';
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
