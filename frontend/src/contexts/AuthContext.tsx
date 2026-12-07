import React, { createContext, useContext, useState, useEffect, useRef, ReactNode } from 'react';
import { User } from '../types';
import { authService } from '../services/auth';
import { tokenStore } from '../services/tokenStore';
import api from '../services/api';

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

// Plazo para el intento de revocar en el servidor (incluye esperar al bootstrap y el refresh
// que pueda hacer el interceptor); pasado el plazo, la sesión local se cierra igualmente.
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

  // Bootstrap silent refresh en curso (resuelve también si falla); logout lo espera.
  const bootstrapRef = useRef<Promise<void>>(Promise.resolve());
  // Se marca al cerrar la sesión local: un refresh de arranque que responda después no la restaura.
  const sessionClosedRef = useRef(false);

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
  // de la BD y la cookie), con el access token aún en memoria; los errores se ignoran.
  // Antes espera al bootstrap: mientras corre, la sesión es válida pero el token aún no está
  // en memoria, y su refresh no debe restaurar la sesión después de cerrarla.
  // Terminado el bootstrap, sin access token no hay sesión que revocar (refresh fallido): es
  // el caso de session-expired, donde llamar daría otro 401, otro refresh fallido y otro
  // session-expired, en bucle.
  // Todo el intento tiene un plazo: una petición que no responde no impide el cierre local.
  const logout = async () => {
    const revoke = async () => {
      await bootstrapRef.current;
      if (tokenStore.get()) {
        await api.post('/auth/logout');
      }
    };
    let deadline: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        revoke(),
        new Promise<void>(resolve => {
          deadline = setTimeout(resolve, LOGOUT_DEADLINE_MS);
        }),
      ]);
    } catch {
      // La sesión local se cierra igualmente
    } finally {
      clearTimeout(deadline);
    }
    sessionClosedRef.current = true;
    setUserState(null);
    setTokenState(null);
    tokenStore.clear();
    localStorage.removeItem('user');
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
        if (sessionClosedRef.current) {
          // Llegó después de un logout ya cerrado: descartar el token (refreshAccessToken lo guardó)
          if (tokenStore.get() === newToken) tokenStore.clear();
          return;
        }
        if (!cancelled) setTokenState(newToken);
      } catch {
        if (!cancelled) {
          // Refresh inválido/expirado: limpiar sesión.
          setUserState(null);
          tokenStore.clear();
          localStorage.removeItem('user');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    bootstrapRef.current = bootstrap();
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
