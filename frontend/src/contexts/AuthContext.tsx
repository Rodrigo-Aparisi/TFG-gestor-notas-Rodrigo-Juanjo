import { draftStore } from '../services/draftStore';
import React, { createContext, useContext, useState, useEffect, useRef, ReactNode } from 'react';
import toast from 'react-hot-toast';
import { keychainFailed } from '../services/appSession';
import { cancelPendingConfirm, confirmDialog } from '../utils/confirmDialog';
import { noteTitle } from '../utils/noteTitle';
import { User } from '../types';
import { authService } from '../services/auth';
import { phone } from '../services/offline/phone';
import { push } from '../services/push';
import { shared } from '../services/shared';
import { endsSession, leavesUnconfirmed, phoneSession } from '../services/offline/phoneSession';
import { shown } from '../services/offline/store';
import { tokenStore, isSessionClosedError, trackLogout } from '../services/tokenStore';
import { beginLogout, closeSession, sessionVersion } from '../services/sessionLifecycle';
import {
  authEvents,
  emitSessionExpired,
  PRIVATE_SESSION_CLOSED_EVENT,
  SESSION_UNCONFIRMED_EVENT,
  TOKEN_UPDATED_EVENT,
} from '../utils/authEvents';
interface AuthContextType {
  user: User | null;
  token: string | null;
  loading: boolean;
  isAuthenticated: boolean;
  setUser: (user: User) => void;
  setToken: (token: string) => void;
  updateUserProfile: (updates: Partial<User>) => void;
  logout: (
    options?: { preserveDrafts?: boolean; discardDrafts?: boolean } | React.MouseEvent
  ) => Promise<boolean>;
}
const UPLOAD_WAIT = 4000;
const atMost = (job: Promise<unknown>) =>
  Promise.race([
    job,
    new Promise(resolve => {
      setTimeout(resolve, UPLOAD_WAIT);
    }),
  ]);
/**
 * Al cerrar sesión se borra lo guardado en el teléfono: antes se intenta subir lo que falta y, si no
 * se puede, se pregunta. Devuelve si se puede cerrar.
 */
async function leavePhone(account: string): Promise<boolean> {
  if (phone.unread()) await atMost(phone.enable(account));
  if (phone.unread()) {
    const accepted = await confirmDialog({
      title: 'No se sabe si queda algo por subir',
      message:
        'Las notas guardadas en este dispositivo no se pueden abrir ahora. Si cierras la sesión, se borran, y lo que no se haya subido no se puede recuperar.',
      confirmText: 'Cerrar sesión y borrarlas',
      cancelText: 'Seguir con la sesión abierta',
      danger: true,
    });
    // Si se han abierto durante la pregunta, ya se puede mirar.
    return accepted && (phone.unread() || leavePhone(account));
  }
  const { store, sync } = phone.state();
  if (store?.pending().length && sync?.state.reachable) await atMost(sync.request());
  const pending = store?.pending() ?? [];
  const waiting = () => shared.waiting(account).catch(() => []);
  const received = shared.available() ? await waiting() : [];
  const count = pending.length + received.length;
  if (!count) return true;
  const one = count === 1;
  const accepted = await confirmDialog({
    title: one ? 'Queda 1 cambio por subir' : `Quedan ${count} cambios por subir`,
    message:
      'Solo están en este dispositivo. Si cierras la sesión ahora, se borran y no se pueden recuperar.',
    items: [
      ...pending.map(entry => noteTitle(shown(entry))),
      ...received.map(({ title, text, url }) => title || text || url || 'Foto compartida'),
    ],
    confirmText: one ? 'Cerrar sesión y perderlo' : 'Cerrar sesión y perderlos',
    cancelText: 'Seguir con la sesión abierta',
    danger: true,
  });
  // Lo escrito durante la pregunta, por ejemplo en otra ventana, no estaba en ella.
  const asked = new Map(pending.map(entry => [entry.id, entry.changed]));
  const listed = new Set(received.map(({ id }) => id));
  return (
    accepted &&
    (await waiting()).every(({ id }) => listed.has(id)) &&
    (store?.pending() ?? []).every(entry => asked.get(entry.id) === entry.changed)
  );
}
const AuthContext = createContext<AuthContextType | undefined>(undefined);
export const AuthProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [user, setUserState] = useState<User | null>(() => {
    const saved = localStorage.getItem('user');
    const initial = saved ? JSON.parse(saved) : null;
    if (initial?.id) {
      draftStore.activate(initial.id);
      phone.activate(initial.id);
      shared.activate(initial.id);
    } else draftStore.suspend();
    return initial;
  });
  const [token, setTokenState] = useState<string | null>(() => tokenStore.get());
  const account = useRef(user?.id);
  // Con copia en el teléfono no se espera a la sesión para enseñar las notas.
  const shownAtStart = useRef(Boolean(localStorage.getItem('user')) && phoneSession.active);
  const [loading, setLoading] = useState(
    () => Boolean(localStorage.getItem('user')) && !shownAtStart.current
  );
  const renderEpoch = tokenStore.epoch();
  const renderVersion = sessionVersion();
  useEffect(() => {
    const closed = () => {
      account.current = undefined;
      draftStore.suspend();
      setUserState(null);
      setTokenState(null);
      setLoading(false);
    };
    const changed = () => setTokenState(tokenStore.get());
    authEvents.addEventListener(PRIVATE_SESSION_CLOSED_EVENT, closed);
    authEvents.addEventListener(TOKEN_UPDATED_EVENT, changed);
    return () => {
      authEvents.removeEventListener(PRIVATE_SESSION_CLOSED_EVENT, closed);
      authEvents.removeEventListener(TOKEN_UPDATED_EVENT, changed);
    };
  }, []);
  useEffect(() => {
    if (user?.id) draftStore.activate(user.id);
  }, [user?.id]);
  const setUser = (value: User) => {
    if (account.current !== value.id) cancelPendingConfirm();
    account.current = value.id;
    draftStore.activate(value.id);
    phone.activate(value.id);
    shared.activate(value.id);
    setUserState(value);
    localStorage.setItem('user', JSON.stringify(value));
  };
  const setToken = (value: string) => {
    tokenStore.set(value);
    setTokenState(value);
  };
  const updateUserProfile = (updates: Partial<User>) => {
    if (!user || renderEpoch !== tokenStore.epoch() || renderVersion !== sessionVersion()) return;
    if (updates.id && updates.id !== user.id) return;
    setUser({ ...user, ...updates });
  };
  const logout = async (
    options?: { preserveDrafts?: boolean; discardDrafts?: boolean } | React.MouseEvent
  ): Promise<boolean> => {
    const epoch = tokenStore.epoch();
    const version = sessionVersion();
    const owner = account.current;
    const preserve = options && 'preserveDrafts' in options && options.preserveDrafts;
    const discard = options && 'discardDrafts' in options && options.discardDrafts;
    if (!preserve && !discard && draftStore.hasPending()) {
      const asked = new Map(draftStore.pending().map(entry => [entry.key, { ...entry.fields }]));
      const accepted = await confirmDialog({
        title: 'Cerrar sesión',
        message: 'Hay texto sin guardar. ¿Quieres descartarlo y cerrar sesión?',
        confirmText: 'Descartar y cerrar sesión',
        danger: true,
      });
      if (
        !accepted ||
        epoch !== tokenStore.epoch() ||
        version !== sessionVersion() ||
        owner !== account.current
      )
        return false;
      // Un guardado puede acabar durante la pregunta. Solo descartamos el texto consultado.
      if (
        draftStore.pending().some(entry => {
          const fields = asked.get(entry.key);
          return (
            !fields ||
            (['title', 'content'] as const).some(
              field => entry.fields[field] !== undefined && fields[field] !== entry.fields[field]
            )
          );
        })
      )
        return false;
    }
    const kept = phone.state().store?.pending().length || phone.unread() || shared.available();
    if (!preserve && !discard && owner && kept) {
      if (
        !(await leavePhone(owner)) ||
        epoch !== tokenStore.epoch() ||
        version !== sessionVersion() ||
        owner !== account.current
      )
        return false;
    }
    cancelPendingConfirm();
    const erased = preserve
      ? undefined
      : Promise.all([phone.logout(), shared.clear(), push.logout()]).catch(() => undefined);
    if (preserve) {
      draftStore.suspend();
      void push.logout(true);
    } else draftStore.clear();
    const access = tokenStore.get();
    const finish = beginLogout();
    setUserState(null);
    setTokenState(null);
    setLoading(false);
    const ending = (async () => {
      const request = new AbortController();
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        await Promise.race([
          authService.revokeSession(access, request.signal),
          new Promise<void>(resolve => {
            timer = setTimeout(() => {
              request.abort();
              resolve();
            }, 3000);
          }),
        ]);
      } catch (error) {
        // La limpieza local ya se hizo, incluso si el servidor falla. Solo falta la llave del iPhone.
        if (keychainFailed(error)) {
          toast.error(
            'No se ha podido borrar del todo la sesión de este iPhone. Entra y vuelve a salir para terminarla.'
          );
        }
      } finally {
        clearTimeout(timer);
        finish();
      }
    })();
    trackLogout(ending);
    await Promise.all([ending, erased]);
    return true;
  };
  useEffect(() => {
    let cancelled = false;
    let checking = false;
    // Pregunta al servidor hasta que diga si la sesión sigue viva. Cada intento tiene su plazo.
    const check = async (starting: boolean) => {
      if (checking) return;
      checking = true;
      const epoch = tokenStore.epoch();
      const version = sessionVersion();
      const current = () =>
        !cancelled && epoch === tokenStore.epoch() && version === sessionVersion();
      let unconfirmed = true;
      while (unconfirmed && current()) {
        try {
          const value = await authService.refreshAccessToken();
          unconfirmed = false;
          if (current()) setTokenState(value);
        } catch (error) {
          unconfirmed = leavesUnconfirmed(error);
          if (current() && !isSessionClosedError(error) && endsSession(error)) {
            closeSession();
            // Al abrir sin copia en el teléfono aún no se ha enseñado nada, y la ruta privada
            // manda a entrar. Con copia las notas ya se enseñaron: hay que decir por qué se van.
            // Cuenta lo que se enseñó al abrir, no la copia de ahora: cerrar la sesión la apaga,
            // y pudo fallar al abrirse antes de que el servidor contestara.
            if (!starting || shownAtStart.current) emitSessionExpired();
          }
        }
      }
      checking = false;
      if (current()) setLoading(false);
    };
    const suspend = () => {
      if (!localStorage.getItem('user')) return;
      setLoading(true);
      void check(false);
    };
    authEvents.addEventListener(SESSION_UNCONFIRMED_EVENT, suspend);
    if (localStorage.getItem('user')) void check(true);
    else setLoading(false);
    return () => {
      cancelled = true;
      authEvents.removeEventListener(SESSION_UNCONFIRMED_EVENT, suspend);
    };
  }, []);
  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        loading,
        isAuthenticated: Boolean(user),
        setUser,
        setToken,
        updateUserProfile,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};
export const useAuth = (): AuthContextType => {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within an AuthProvider');
  return context;
};
export default AuthContext;
