import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import toast, { Toaster } from 'react-hot-toast';
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { SwipeToast } from '../SwipeToast';

const undo = vi.fn();
let box: HTMLElement;

beforeAll(() => {
  // jsdom no trae ni la captura del puntero ni sus coordenadas.
  Element.prototype.setPointerCapture = vi.fn();
  if (!window.PointerEvent)
    window.PointerEvent = class extends MouseEvent {
      pointerId: number;
      constructor(type: string, init: PointerEventInit = {}) {
        super(type, init);
        this.pointerId = init.pointerId ?? 0;
      }
    } as unknown as typeof PointerEvent;
});

beforeEach(async () => {
  undo.mockClear();
  render(<Toaster toastOptions={{ removeDelay: 0 }}>{item => <SwipeToast item={item} />}</Toaster>);
  act(() => void toast(<button onClick={undo}>Deshacer</button>, { duration: Infinity }));
  box = (await screen.findByText('Deshacer')).closest('.swipe-toast') as HTMLElement;
});
afterEach(() => act(() => toast.remove()));

const drag = (x: number, y: number) => {
  const button = screen.getByText('Deshacer');
  const at = (clientX: number, clientY: number) => ({ pointerId: 1, button: 0, clientX, clientY });
  fireEvent.pointerDown(button, at(100, 100));
  fireEvent.pointerMove(button, at(100 + x / 2, 100 + y / 2));
  fireEvent.pointerMove(button, at(100 + x, 100 + y));
  fireEvent.pointerUp(button, at(100 + x, 100 + y));
  fireEvent.click(button, { detail: 1 });
};
const gone = () => waitFor(() => expect(screen.queryByText('Deshacer')).toBeNull());

it.each([
  ['la derecha', 90, 0],
  ['la izquierda', -90, 0],
  ['arriba', 0, -45],
])('deslizarlo hacia %s lo quita sin pulsar su botón', async (_, x, y) => {
  drag(x, y);
  await gone();
  expect(undo).not.toHaveBeenCalled();
});

it.each([
  ['poco', 30, 0],
  ['hacia abajo', 0, 90],
])('deslizarlo %s lo deja en su sitio', (_, x, y) => {
  drag(x, y);
  expect(box.style.transform).toBe('');
  expect(box.style.opacity).toBe('');
  expect(undo).not.toHaveBeenCalled();
  // El siguiente toque sí es un clic.
  drag(0, 0);
  expect(undo).toHaveBeenCalledTimes(1);
});

it('un toque tembloroso sigue pulsando el botón', () => {
  drag(6, 5);
  expect(undo).toHaveBeenCalledTimes(1);
});

it('si vuelve con el mismo id mientras se va, se ve otra vez', () => {
  const again = () => toast(<button onClick={undo}>Deshacer</button>, { id: 'mismo' });
  act(() => {
    toast.remove();
    again();
  });
  const card = () => screen.getByText('Deshacer').closest('.swipe-toast') as HTMLElement;
  drag(90, 0);
  expect(card().style.opacity).toBe('0');
  act(() => void again());
  expect(card().style.opacity).toBe('');
  expect(card().style.transform).toBe('');
});
