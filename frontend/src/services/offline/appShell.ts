import { clientLogger } from '../../utils/clientLogger';
import { draftStore } from '../draftStore';
import { installed, phone } from './phone';
import { pushMark } from './pushMark';

/**
 * La app guardada en el teléfono, para que abra sin conexión: se instala donde hay copia de las
 * notas y se quita al borrarla. Instalada en el teléfono se queda siempre, porque sin ella no
 * llega lo que otra app comparte con Olympus. Con los avisos activados también se queda: es quien
 * los enseña. Aquí se sabe si hay una versión nueva esperando.
 */
const EVERY = 60 * 60_000;
let registration: ServiceWorkerRegistration | undefined;
let waiting = false;
let checked = 0;
const listeners = new Set<() => void>();

function look() {
  const next = !!registration?.waiting && !!navigator.serviceWorker.controller;
  if (next === waiting) return;
  waiting = next;
  listeners.forEach(listener => listener());
}

function check() {
  if (!registration || document.visibilityState !== 'visible' || Date.now() - checked < EVERY)
    return;
  checked = Date.now();
  // Sin conexión falla, y ya se mirará otra vez.
  void registration.update().catch(() => (checked = 0));
}

async function install() {
  if (registration || !import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  try {
    registration = await navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' });
    checked = Date.now();
    registration.addEventListener('updatefound', () =>
      registration?.installing?.addEventListener('statechange', look)
    );
    navigator.serviceWorker.addEventListener('controllerchange', look);
    look();
  } catch (error) {
    clientLogger.error('No se pudo guardar la app en el teléfono', error);
  }
}

export const appShell = {
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  /** Hay una versión nueva lista para usar. */
  waiting: () => waiting,

  /** Pasa a la versión nueva, después de guardar lo que se estaba escribiendo. */
  async update() {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    for (let i = 0; i < 20 && draftStore.hasPending(); i++)
      await new Promise(resolve => setTimeout(resolve, 100));
    const next = registration?.waiting;
    if (!next) return window.location.reload();
    navigator.serviceWorker.addEventListener('controllerchange', () => window.location.reload(), {
      once: true,
    });
    next.postMessage('actualizar');
  },

  /** La instala si hace falta y espera a que funcione. */
  async ready(): Promise<ServiceWorkerRegistration> {
    await install();
    // Sin instalar, `ready` no contestaría nunca.
    if (!registration) throw new Error('Este navegador no deja instalar la app');
    return await navigator.serviceWorker.ready;
  },

  /** Al borrar la copia, la app vuelve a ser una web normal. */
  async remove() {
    if (installed() || pushMark.get() || !('serviceWorker' in navigator)) return;
    const found = registration ?? (await navigator.serviceWorker.getRegistration('/'));
    registration = undefined;
    look();
    await found?.unregister();
    for (const key of await caches.keys())
      if (key.startsWith('olympus-app-')) await caches.delete(key);
  },
};

const follow = () => {
  if (phone.state().mode === 'on' || installed() || pushMark.get()) void install();
};
phone.subscribe(follow);
follow();
document.addEventListener('visibilitychange', check);
window.addEventListener('online', check);
