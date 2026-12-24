import { act, fireEvent, render, screen } from '@testing-library/react';
import { Toaster, toast } from 'react-hot-toast';
import { InstallNotice } from '../Install';

const TITLE = 'Ten Olympus en tu móvil';
let agent: string;
/** Chrome ofrece instalar la web; devuelve lo que hace su ventana. */
const offer = () => {
  const prompt = vi.fn().mockResolvedValue(undefined);
  const event = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), {
    prompt,
    userChoice: Promise.resolve({ outcome: 'accepted' }),
  });
  act(() => void window.dispatchEvent(event));
  return prompt;
};
const show = () =>
  render(
    <>
      <InstallNotice />
      <Toaster />
    </>
  );

beforeEach(() => {
  toast.remove();
  localStorage.clear();
  agent = 'Android';
  vi.spyOn(navigator, 'userAgent', 'get').mockImplementation(() => agent);
  vi.spyOn(window, 'matchMedia').mockImplementation(
    query => ({ matches: query === '(pointer: coarse)' }) as MediaQueryList
  );
});
afterEach(() => vi.restoreAllMocks());

it('en iPhone enseña los pasos, y no vuelve a ofrecerlo', () => {
  agent = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)';
  const { unmount } = show();
  fireEvent.click(screen.getByRole('button', { name: 'Instalar' }));
  expect(screen.getByText('Toca Compartir en el navegador')).toBeInTheDocument();
  unmount();
  show();
  expect(screen.queryByText(TITLE)).toBeNull();
});

it('en Android espera a que el navegador lo permita y abre su ventana', async () => {
  show();
  expect(screen.queryByText(TITLE)).toBeNull();
  const prompt = offer();
  await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Instalar' })));
  expect(prompt).toHaveBeenCalledOnce();
  expect(screen.queryByText(TITLE)).toBeNull();
});

it('Ahora no lo quita y dice dónde encontrarlo', async () => {
  show();
  offer();
  fireEvent.click(screen.getByRole('button', { name: 'Ahora no' }));
  expect(screen.queryByText(TITLE)).toBeNull();
  expect(await screen.findByText('Puedes instalarla cuando quieras desde Más')).toBeInTheDocument();
});
