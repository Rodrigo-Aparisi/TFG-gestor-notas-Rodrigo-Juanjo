import type { PushAccount, PushSettings } from '../types';
import { clientLogger } from '../utils/clientLogger';
import { getErrorCode } from '../utils/errorMessages';
import { pushApi } from './api';
import { installApp } from './installApp';
import { appShell } from './offline/appShell';
import { phone } from './offline/phone';
import { pushMark } from './offline/pushMark';
import { isSessionClosedError, tokenStore } from './tokenStore';

/**
 * Los avisos en este aparato. El permiso lo da la persona con un toque, el navegador da la
 * dirección a la que se envía y el servidor la guarda junto a la sesión.
 */
export type PushStatus =
  | 'unknown' // aún no ha contestado el servidor
  | 'unavailable' // el servidor no envía avisos
  | 'unsupported' // este navegador no los tiene
  | 'install' // en el iPhone solo existen con la app en la pantalla de inicio
  | 'off'
  | 'blocked' // el sistema los tiene prohibidos y solo se cambia en sus ajustes
  | 'on';

export interface PushState {
  status: PushStatus;
  account: PushAccount | null;
  /** El de este navegador, si tiene los avisos activados. */
  device: string | null;
}

/** Donde el service worker guarda lo pulsado en un aviso sin conexión. */
const ACTIONS = 'olympus-actions';

let owner: string | null = null;
let account: PushAccount | null = null;
let state: PushState = { status: 'unknown', account: null, device: null };
const listeners = new Set<() => void>();
const reminderListeners = new Set<() => void>();

const supported = () =>
  'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

const mine = () => {
  const mark = pushMark.get();
  return mark && mark.user === owner && account?.devices.some(({ id }) => id === mark.device)
    ? mark.device
    : null;
};

function status(): PushStatus {
  if (!account) return 'unknown';
  if (!account.publicKey) return 'unavailable';
  if (installApp.way() === 'apple' && !installApp.installed()) return 'install';
  if (!supported()) return 'unsupported';
  if (Notification.permission === 'denied') return 'blocked';
  return Notification.permission === 'granted' && mine() ? 'on' : 'off';
}

function changed() {
  const next = status();
  state = { status: next, account, device: next === 'on' ? mine() : null };
  listeners.forEach(listener => listener());
}
installApp.subscribe(changed);

const remindersChanged = () => reminderListeners.forEach(listener => listener());

/** Cómo se llama este aparato en la lista de la cuenta. */
export function deviceName(agent = navigator.userAgent, touch = navigator.maxTouchPoints): string {
  const system = /iPhone/.test(agent)
    ? 'iPhone'
    : /iPad/.test(agent) || (/Macintosh/.test(agent) && touch > 1)
      ? 'iPad'
      : /Android/.test(agent)
        ? 'Android'
        : /Macintosh/.test(agent)
          ? 'Mac'
          : /Windows/.test(agent)
            ? 'Windows'
            : /Linux/.test(agent)
              ? 'Linux'
              : 'Otro aparato';
  const browser = /Edg/.test(agent)
    ? 'Edge'
    : /SamsungBrowser/.test(agent)
      ? 'Samsung Internet'
      : /Firefox|FxiOS/.test(agent)
        ? 'Firefox'
        : /Chrome|CriOS/.test(agent)
          ? 'Chrome'
          : /Safari/.test(agent)
            ? 'Safari'
            : '';
  return browser ? `${system}, ${browser}` : system;
}

/** La llave pública viene en base64url y el navegador la quiere en bytes. */
const bytes = (key: string) =>
  Uint8Array.from(atob(key.replace(/-/g, '+').replace(/_/g, '/')), char => char.charCodeAt(0));
const sameKey = (used: ArrayBuffer | null, key: Uint8Array) => {
  const old = used && new Uint8Array(used);
  return !!old && old.length === key.length && old.every((byte, index) => byte === key[index]);
};

const registered = async () =>
  'serviceWorker' in navigator ? await navigator.serviceWorker.getRegistration('/') : undefined;

/** Da de alta este navegador, o lo confirma con la sesión de ahora. */
async function register(user: string, publicKey: string, current: () => boolean) {
  const { pushManager } = await appShell.ready();
  const key = bytes(publicKey);
  let subscription = await pushManager.getSubscription();
  // Hecha con otra llave, el servicio de avisos rechazaría todos los envíos.
  if (subscription && !sameKey(subscription.options.applicationServerKey, key)) {
    await subscription.unsubscribe();
    subscription = null;
  }
  subscription ??= await pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: key,
  });
  const { endpoint, keys } = subscription.toJSON();
  if (!current()) return;
  const { deviceId, ...next } = await pushApi.add({
    endpoint: endpoint ?? '',
    p256dh: keys?.p256dh ?? '',
    auth: keys?.auth ?? '',
    name: deviceName(),
  });
  if (!current()) return;
  pushMark.set({ user, device: deviceId });
  account = next;
}

/** Este navegador deja de recibir, aunque el servidor no conteste. */
async function forget() {
  pushMark.clear();
  try {
    const registration = await registered();
    const subscription = await registration?.pushManager?.getSubscription();
    await subscription?.unsubscribe();
    for (const shown of (await registration?.getNotifications?.()) ?? []) shown.close();
    if ('caches' in window) await caches.delete(ACTIONS);
  } catch {
    clientLogger.error('No se pudieron quitar los avisos de este navegador');
  }
}

/** Una respuesta de otra cuenta o de una sesión anterior no vale. */
const sameSession = (user: string | null) => {
  const epoch = tokenStore.epoch();
  return () => epoch === tokenStore.epoch() && owner === user;
};

export const push = {
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  state: () => state,

  /** Si la cuenta tiene dónde recibir avisos. Sin respuesta aún, vale lo que sabe este aparato. */
  hasDevices(): boolean {
    if (account) return account.devices.length > 0;
    const mark = pushMark.get();
    return !!mark && !mark.ended && mark.user === owner;
  },

  /** Los recordatorios han cambiado fuera de esta página: en un aviso o en el servidor. */
  onReminders(listener: () => void) {
    reminderListeners.add(listener);
    return () => {
      reminderListeners.delete(listener);
    };
  },
  remindersChanged,

  /** Al entrar y al volver a la app: pregunta por la cuenta y confirma este aparato. */
  async activate(user: string): Promise<void> {
    if (owner !== user) {
      owner = user;
      account = null;
      changed();
    }
    const current = sameSession(user);
    const before = pushMark.get();
    // Este navegador avisaba a otra cuenta: lo suyo no puede sonar aquí.
    if (before && before.user !== user) await forget();
    try {
      const next = await pushApi.get();
      if (!current()) return;
      account = next;
      const mark = pushMark.get();
      if (mark && next.publicKey && supported()) {
        const listed = next.devices.some(({ id }) => id === mark.device);
        // Quitado desde otro aparato: no se vuelve a dar de alta solo.
        if (!listed && !mark.ended) await forget();
        else if (Notification.permission === 'granted')
          await register(user, next.publicKey, current);
        else {
          // Sin permiso nada suena aquí: fuera, para que el correo cubra lo suyo.
          if (listed) await pushApi.remove(mark.device);
          if (!current()) return;
          account = { ...next, devices: next.devices.filter(({ id }) => id !== mark.device) };
          await forget();
        }
      }
    } catch (error) {
      // Sin conexión se vuelve a intentar al recuperarla.
      if (!isSessionClosedError(error)) clientLogger.error('No se pudieron mirar los avisos');
    }
    if (current()) changed();
  },

  /** Desde un toque: pide el permiso y da de alta este aparato. */
  async enable(): Promise<'on' | 'blocked' | 'dismissed'> {
    const user = owner;
    const publicKey = account?.publicKey;
    if (!user || !publicKey) return 'dismissed';
    const current = sameSession(user);
    const permission = await Notification.requestPermission();
    if (!current()) return 'dismissed';
    changed();
    if (permission !== 'granted') return permission === 'denied' ? 'blocked' : 'dismissed';
    await register(user, publicKey, current);
    if (!current()) return 'dismissed';
    changed();
    // Con el primer aparato, los pendientes que avisaban por correo suenan también aquí.
    remindersChanged();
    return 'on';
  },

  /** Quita un aparato de la cuenta, este incluido. */
  async remove(id: string): Promise<void> {
    const current = sameSession(owner);
    const here = id === pushMark.get()?.device;
    await pushApi.remove(id);
    if (!current()) return;
    if (account)
      account = { ...account, devices: account.devices.filter(device => device.id !== id) };
    if (here) {
      await forget();
      if (phone.state().mode === 'off') await appShell.remove();
    }
    changed();
  },

  /** Se ve cambiado enseguida y, si falla, vuelve a como estaba. */
  async configure(patch: Partial<PushSettings>): Promise<void> {
    const before = account?.settings;
    if (!before) return;
    const current = sameSession(owner);
    const show = (settings: Partial<PushSettings>) => {
      if (!account?.settings) return;
      account = { ...account, settings: { ...account.settings, ...settings } };
      changed();
    };
    show(patch);
    try {
      await pushApi.configure(patch);
    } catch (error) {
      if (current())
        show(
          Object.fromEntries(
            Object.keys(patch).map(key => [key, before[key as keyof PushSettings]])
          )
        );
      throw error;
    }
  },

  /** Uno de prueba a este aparato. */
  async test(): Promise<void> {
    const { device } = state;
    if (!device) return;
    try {
      await pushApi.test(device);
    } catch (error) {
      // El servicio de avisos ya no lo conoce: el servidor lo ha quitado y aquí se nota.
      if (getErrorCode(error) === 'PUSH_GONE' && owner) await push.activate(owner);
      throw error;
    }
  },

  /** Al cerrar sesión se apagan al momento. Si la sesión terminó sola, el aparato sigue. */
  async logout(ended = false): Promise<void> {
    owner = null;
    account = null;
    changed();
    const mark = pushMark.get();
    if (!ended) await forget();
    else if (mark) pushMark.set({ ...mark, ended: true });
  },
};
