import { fillScreen, isNativeApp, openInNotes } from '../nativeApp';
import { installed } from '../offline/phone';

const inside = (native: boolean) => vi.stubGlobal('Capacitor', { isNativePlatform: () => native });
const viewport = () => document.querySelector<HTMLMetaElement>('meta[name="viewport"]')!.content;

beforeEach(() => {
  document.head.innerHTML =
    '<meta name="viewport" content="width=device-width, initial-scale=1" />';
});
afterEach(() => {
  vi.unstubAllGlobals();
  document.head.innerHTML = '';
  window.history.replaceState(null, '', '/');
});

it('dentro de la app cuenta como instalada y ocupa toda la pantalla', () => {
  inside(true);
  expect(isNativeApp()).toBe(true);
  expect(installed()).toBe(true);
  fillScreen();
  expect(viewport()).toBe('width=device-width, initial-scale=1, viewport-fit=cover');
});

it('en el navegador no cambia nada, tampoco con Capacitor en modo web', () => {
  for (const start of [() => undefined, () => inside(false)]) {
    start();
    expect(isNativeApp()).toBe(false);
    expect(installed()).toBe(false);
    fillScreen();
    expect(viewport()).toBe('width=device-width, initial-scale=1');
  }
});

it('la app abre en las notas y no en la portada; otra ruta y el navegador se quedan igual', () => {
  const opens = (native: boolean, path: string) => {
    inside(native);
    window.history.replaceState(null, '', path);
    openInNotes();
    return window.location.pathname;
  };
  expect(opens(true, '/')).toBe('/notes');
  expect(opens(true, '/inbox')).toBe('/inbox');
  expect(opens(false, '/')).toBe('/');
});
