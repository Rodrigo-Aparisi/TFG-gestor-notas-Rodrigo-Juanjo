import React, { createContext, useContext, useState, useEffect, ReactNode } from 'react';
import { User } from '../types';
import { authService } from '../services/auth';
import { tokenStore, isSessionClosedError, trackLogout } from '../services/tokenStore';
import { emitPrivateSessionClosed } from '../utils/authEvents';

interface AuthContextType {
  user: User | null;
  token: string | null;
  loading: boolean;
  isAuthenticated: boolean;
  setUser: (user: User) => void;
  setToken: (token: string) => void;
  updateUserProfile: (updates: Partial<User>) => void;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

// Plazo para el intento de revocar en el servidor; pasado el plazo, la sesión local se cierra
// igualmente.
const LOGOUT_DEADLINE_MS = 3000;

interface AuthProviderProps {
  children: ReactNode;
}

export const AuthProvider: React.FC<AuthProviderProps> = ({ children }) => {
  // user es el marcador de sesión persistente; sobrevive a recargas.
  const [user, setUserState] = useState<User | null>(() => {
    const savedUser = localStorage.getItem('user');
    return savedUser ? JSON.parse(savedUser) : null;
  });

  // El access token vive solo en memoria (tokenStore) + este estado React.
  const [token, setTokenState] = useState<string | null>(() => tokenStore.get());

  // loading = true mientras corre el bootstrap silent refresh al arrancar.
  const [loading, setLoading] = useState<boolean>(() => Boolean(localStorage.getItem('user')));

  // isAuthenticated se deriva del marcador de sesión, no del token (que en
  // una recarga aún no se ha repoblado en memoria).
  const isAuthenticated = Boolean(user);

  // setUser function
  const setUser = (newUser: User) => {
    setUserState(newUser);
    localStorage.setItem('user', JSON.stringify(newUser));
  };

  // setToken function: memoria + estado React (NO localStorage)
  const setToken = (newToken: string) => {
    setTokenState(newToken);
    tokenStore.set(newToken);
  };

  // updateUserProfile function
  const updateUserProfile = (updates: Partial<User>) => {
    if (user) {
      const updatedUser = { ...user, ...updates };
      setUserState(updatedUser);
      localStorage.setItem('user', JSON.stringify(updatedUser));
    }
  };

  // logout function: primero pide al backend que revoque la sesión (borra el refresh token
  // de la BD y la cookie, y el access token si lo hay); los errores se ignoran. No espera al
  // bootstrap: la cookie basta para revocar, también mientras el access token aún no está.
  // La petición tiene un plazo: si no responde, se cancela y la sesión local se cierra
  // igualmente. El login espera a que todo el logout termine (trackLogout) antes de enviar
  // credenciales: ni su limpieza ni su respuesta, que borra la cookie del refresh token, afectan
  // a esa sesión nueva. Un logout que empiece con las credenciales ya enviadas queda fuera.
  const logout = (): Promise<void> => {
    emitPrivateSessionClosed();
    const ending = (async () => {
      const request = new AbortController();
      let deadline: ReturnType<typeof setTimeout> | undefined;
      try {
        await Promise.race([
          authService.revokeSession(tokenStore.get(), request.signal),
          new Promise<void>(resolve => {
            deadline = setTimeout(() => {
              request.abort();
              resolve();
            }, LOGOUT_DEADLINE_MS);
          }),
        ]);
      } catch {
        // La sesión local se cierra igualmente
      } finally {
        clearTimeout(deadline);
      }
      setUserState(null);
      setTokenState(null);
      tokenStore.clear();
      localStorage.removeItem('user');
      // Si el refresh de arranque sigue pendiente (o no responde nunca), no hay nada que
      // esperar: sin esto, PrivateRoute mostraría el cargador también tras un nuevo login.
      setLoading(false);
    })();
    trackLogout(ending);
    return ending;
  };

  // Bootstrap silent refresh: al arrancar, si hay sesión previa (user en
  // localStorage) repuebla el access token en memoria usando la cookie HttpOnly.
  useEffect(() => {
    let cancelled = false;

    const bootstrap = async () => {
      if (!localStorage.getItem('user')) {
        setLoading(false);
        return;
      }
      try {
        const newToken = await authService.refreshAccessToken();
        if (!cancelled) setTokenState(newToken);
      } catch (error) {
        // Si un logout cerró la sesión durante el refresh, no tocar el usuario: ya está
        // limpio y puede haber otra sesión iniciada.
        if (!cancelled && !isSessionClosedError(error)) {
          // Refresh inválido/expirado: limpiar sesión.
          setUserState(null);
          tokenStore.clear();
          localStorage.removeItem('user');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    bootstrap();
    return () => {
      cancelled = true;
    };
  }, []);

  const value: AuthContextType = {
    user,
    token,
    loading,
    isAuthenticated,
    setUser,
    setToken,
    updateUserProfile,
    logout,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

// Custom hook to use the AuthContext
export const useAuth = (): AuthContextType => {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};

export default AuthContext;
