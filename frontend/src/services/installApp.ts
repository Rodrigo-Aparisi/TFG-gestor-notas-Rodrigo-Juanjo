import { installed } from './offline/phone';

/** Lo que da Chrome para instalar la web; el navegador solo lo ofrece una vez por carga. */
interface InstallPrompt extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}
/** Cómo se instala aquí: con un botón, con los pasos del iPhone o desde el menú del navegador. */
export type InstallWay = 'button' | 'apple' | 'menu';

const DISMISSED = 'olympus.install';
let prompt: InstallPrompt | undefined;
let done = false;
let snapshot = {};
const listeners = new Set<() => void>();
const changed = () => {
  snapshot = {};
  listeners.forEach(listener => listener());
};

window.addEventListener('beforeinstallprompt', event => {
  event.preventDefault();
  prompt = event as InstallPrompt;
  changed();
});
window.addEventListener('appinstalled', () => {
  prompt = undefined;
  done = true;
  changed();
});

// Un iPad se presenta como un Mac, pero con pantalla táctil.
const apple = () =>
  /iPhone|iPad|iPod/.test(navigator.userAgent) ||
  (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

export const installApp = {
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  snapshot: () => snapshot,

  installed: () => done || installed(),
  way: (): InstallWay => (prompt ? 'button' : apple() ? 'apple' : 'menu'),

  /** Si toca ofrecerlo: en un móvil o una tableta donde se pueda, y una sola vez. */
  offered: () =>
    !installApp.installed() &&
    installApp.way() !== 'menu' &&
    window.matchMedia?.('(pointer: coarse)')?.matches === true &&
    localStorage.getItem(DISMISSED) === null,
  dismiss() {
    localStorage.setItem(DISMISSED, 'visto');
    changed();
  },

  /** La ventana del navegador. `false` si la persona no quiso. */
  async ask(): Promise<boolean> {
    const event = prompt;
    if (!event) return false;
    prompt = undefined;
    changed();
    await event.prompt();
    return (await event.userChoice).outcome === 'accepted';
  },
};
