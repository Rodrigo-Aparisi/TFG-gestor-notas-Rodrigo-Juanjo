import { renderHook } from '@testing-library/react';
import { expect, it } from 'vitest';
import { useHeldOrder } from '../useHeldOrder';

const rows = (ids: string) => ids.split('').map(id => ({ id }));
const setup = (ids: string) =>
  renderHook(
    ({ sorted, all, holding, view, hideNew }) =>
      useHeldOrder(rows(sorted), rows(all ?? sorted), holding, view, hideNew)
        .map(row => row.id)
        .join(''),
    {
      initialProps: { sorted: ids, all: undefined, holding: false, view: 'v' } as {
        sorted: string;
        all?: string;
        holding: boolean;
        view: string;
        hideNew?: boolean;
      },
    }
  );

it('retiene el orden mientras hay una nota abierta y lo suelta al cerrar', () => {
  const { result, rerender } = setup('abc');
  rerender({ sorted: 'abc', holding: true, view: 'v' });
  rerender({ sorted: 'bac', holding: true, view: 'v' });
  expect(result.current).toBe('abc');
  rerender({ sorted: 'bac', holding: false, view: 'v' });
  expect(result.current).toBe('bac');
});

it('una nota nueva sale la primera, una borrada se va y una que deja el filtro se queda', () => {
  const { result, rerender } = setup('abc');
  rerender({ sorted: 'abc', holding: true, view: 'v' });
  rerender({ sorted: 'a', all: 'abn', holding: true, view: 'v' });
  expect(result.current).toBe('nab');
});

it('detrás de una ventana, la nota nueva espera a que se cierre', () => {
  const { result, rerender } = setup('abc');
  rerender({ sorted: 'abc', holding: true, view: 'v', hideNew: true });
  rerender({ sorted: 'nabc', holding: true, view: 'v', hideNew: true });
  expect(result.current).toBe('abc');
  rerender({ sorted: 'nabc', holding: false, view: 'v', hideNew: true });
  expect(result.current).toBe('nabc');
});

it('cambiar la búsqueda o la carpeta reordena aunque haya una nota abierta', () => {
  const { result, rerender } = setup('abc');
  rerender({ sorted: 'abc', holding: true, view: 'v' });
  rerender({ sorted: 'cb', all: 'abc', holding: true, view: 'otra' });
  expect(result.current).toBe('cb');
});
