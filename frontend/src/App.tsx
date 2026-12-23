import { PendingDrafts } from './components/Notes/SaveStatus';
import { CancelConfirmOnNavigation, ConfirmHost } from './components/ConfirmHost';
import ErrorBoundary from './components/ErrorBoundary';
import React, { useEffect, useRef, Suspense } from 'react';
import {
  BrowserRouter as Router,
  Routes,
  Route,
  Navigate,
  useNavigate,
  useLocation,
} from 'react-router-dom';
import { Toaster } from 'react-hot-toast';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { SettingsProvider } from './contexts/SettingsContext';
import { accountService } from './services/accountService';
import { returnPath } from './services/returnPath';
import { clearResetToken } from './services/resetToken';
import themeService from './services/themeService';
import themeConfig from './config/themeConfig.json';
import { authEvents, SESSION_EXPIRED_EVENT } from './utils/authEvents';
import { clientLogger } from './utils/clientLogger';
import { FoldersProvider } from './contexts/FoldersContext';
import Header from './components/Layout/Header';
import Navigation from './components/Layout/Navigation';
import PrivateRoute from './components/PrivateRoute';
import { ToastLimit } from './components/ToastLimit';
import { lazyPage } from './lazyPage';
import './App.css';

// Lazy load pages for better initial bundle size
const Home = lazyPage(() => import('./pages/Home'));
const Login = lazyPage(() => import('./pages/Login'));
const Notes = lazyPage(() => import('./pages/Notes'));
const Trash = lazyPage(() => import('./pages/Trash'));
const Settings = lazyPage(() => import('./pages/settings'));
const Reminders = lazyPage(() => import('./pages/Reminders'));
const Groups = lazyPage(() => import('./pages/Groups'));
const ForgotPassword = lazyPage(() => import('./pages/ForgotPassword'));
const ResetPassword = lazyPage(() => import('./pages/ResetPassword'));

type ThemeType = keyof typeof themeConfig.themes;

/**
 * Loading fallback component for Suspense
 */
const PageLoader: React.FC = () => (
  <div className="page-loader">
    <div className="loader-spinner" />
    <p>Cargando...</p>
  </div>
);

export const SessionGuard: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const navigate = useNavigate();
  const { logout, user } = useAuth();
  const { pathname, search } = useLocation();
  const here = useRef({ path: '', account: user?.id });
  here.current = { path: pathname + search, account: user?.id };

  useEffect(() => {
    const handler = () => {
      const { path, account } = here.current;
      if (account) returnPath.save(path, account);
      void logout({ preserveDrafts: true });
      navigate('/login', { replace: true });
    };
    authEvents.addEventListener(SESSION_EXPIRED_EVENT, handler);
    return () => authEvents.removeEventListener(SESSION_EXPIRED_EVENT, handler);
  }, [navigate, logout]);

  return <>{children}</>;
};

const ThemeLoader: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user } = useAuth();

  useEffect(() => {
    const loadUserTheme = async () => {
      try {
        if (user?.id) {
          const savedTheme = localStorage.getItem('userTheme');
          if (savedTheme && savedTheme in themeConfig.themes) {
            themeService.setTheme(savedTheme as ThemeType);
          } else {
            const userSettings = await accountService.getUserSettings(user.id);
            if (userSettings?.theme && userSettings.theme in themeConfig.themes) {
              themeService.setTheme(userSettings.theme as ThemeType);
            } else {
              themeService.resetToDefault();
            }
          }
        } else {
          themeService.resetToDefault();
        }
      } catch {
        clientLogger.error('Error al cargar el tema');
        themeService.resetToDefault();
      }
    };

    loadUserTheme();
  }, [user]);

  return <>{children}</>;
};

function ResetTokenLifetime() {
  const location = useLocation();
  useEffect(() => {
    if (location.pathname !== '/reset-password') clearResetToken();
  }, [location.pathname]);
  return null;
}

/** El desplazamiento es del body, así que cada página nueva empieza donde quedó la anterior. */
function ScrollToTopOnNavigation() {
  const { pathname } = useLocation();
  useEffect(() => {
    document.body.scrollTop = 0;
    document.documentElement.scrollTop = 0;
  }, [pathname]);
  return null;
}

/** Con sesión, la barra de navegación; sin ella, la cabecera con el botón de entrar. */
function Shell({ children }: { children: React.ReactNode }) {
  const { user, isAuthenticated, loading } = useAuth();
  // Hasta que el arranque confirma la sesión no se piden las carpetas.
  return (
    <FoldersProvider account={loading ? null : (user?.id ?? null)}>
      <div className={`app ${isAuthenticated ? 'app-signed' : ''}`}>
        {isAuthenticated ? <Navigation /> : <Header />}
        {children}
      </div>
    </FoldersProvider>
  );
}

function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <ConfirmHost />
        <SettingsProvider>
          <Router>
            <ResetTokenLifetime />
            <CancelConfirmOnNavigation />
            <ScrollToTopOnNavigation />
            <SessionGuard>
              <ThemeLoader>
                <Toaster
                  position="top-center"
                  containerStyle={{ top: 'calc(var(--header-total) + 0.5rem)' }}
                  toastOptions={{
                    duration: 4000,
                    style: {
                      background: 'var(--color-panel)',
                      color: 'var(--color-ink)',
                      border: '1px solid var(--color-field)',
                      borderRadius: '8px',
                      padding: '0.5rem 1rem',
                    },
                    success: {
                      iconTheme: {
                        primary: 'var(--color-gold)',
                        secondary: 'var(--color-on-gold)',
                      },
                    },
                    error: {
                      iconTheme: {
                        primary: 'var(--color-danger)',
                        secondary: 'var(--color-on-gold)',
                      },
                      duration: 5000,
                    },
                  }}
                />
                <ToastLimit />
                <Shell>
                  <main className="main-content">
                    <PendingDrafts />
                    <Suspense fallback={<PageLoader />}>
                      <Routes>
                        {/* Ruta principal accesible sin autenticación */}
                        <Route path="/" element={<Home />} />

                        <Route path="/login" element={<Login />} />
                        <Route path="/forgot-password" element={<ForgotPassword />} />
                        <Route path="/reset-password" element={<ResetPassword />} />

                        <Route
                          path="/notes"
                          element={
                            <PrivateRoute>
                              <Notes />
                            </PrivateRoute>
                          }
                        />

                        <Route
                          path="/trash"
                          element={
                            <PrivateRoute>
                              <Trash />
                            </PrivateRoute>
                          }
                        />

                        <Route
                          path="/reminders"
                          element={
                            <PrivateRoute>
                              <Reminders />
                            </PrivateRoute>
                          }
                        />

                        <Route
                          path="/settings"
                          element={
                            <PrivateRoute>
                              <Settings />
                            </PrivateRoute>
                          }
                        />

                        <Route
                          path="/groups"
                          element={
                            <PrivateRoute>
                              <Groups />
                            </PrivateRoute>
                          }
                        />

                        {/* Ruta por defecto */}
                        <Route path="*" element={<Navigate to="/" replace />} />
                      </Routes>
                    </Suspense>
                  </main>
                </Shell>
              </ThemeLoader>
            </SessionGuard>
          </Router>
        </SettingsProvider>
      </AuthProvider>
    </ErrorBoundary>
  );
}

export default App;
