import React, { useState, useEffect, useRef } from 'react';
import { useNavigate, useLocation, Link } from 'react-router-dom';
import { authService } from '../services/auth';
import { EntryError } from '../services/entryError';
import { canUsePasskeys, passkeysOn } from '../services/passkeySupport';
import { returnPath } from '../services/returnPath';
import { sessionVersion } from '../services/sessionLifecycle';
import { useAuth } from '../contexts/AuthContext';
import { AiOutlineEye, AiOutlineEyeInvisible } from 'react-icons/ai';
import { hasMinLength } from '../utils/password';
import { SecondStepEntry } from '../components/Auth/SecondStepEntry';
import PasswordStrengthIndicator from '../components/Auth/PasswordStrengthIndicator';
import '../styles/auth.css';

interface LocationState {
  message?: string;
}

interface LoginData {
  email: string;
  password: string;
}

interface RegisterData {
  username: string;
  email: string;
  password: string;
}

const isValidPassword = (password: string) =>
  hasMinLength(password) && [/[A-Z]/, /[a-z]/, /[0-9]/].every(rule => rule.test(password));

const Login: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const locationState = location.state as LocationState;
  const { setToken, setUser } = useAuth();

  // Estado para el mensaje de éxito (por ejemplo, después de restablecer la contraseña)
  const [successMessage, setSuccessMessage] = useState<string | undefined>(locationState?.message);

  useEffect(() => {
    if (authService.isAuthenticated()) {
      navigate('/notes', { replace: true });
    }
  }, [navigate]);

  // Al cerrar la sesión se llega aquí antes de que la otra página mande su mensaje
  useEffect(() => {
    if (locationState?.message) setSuccessMessage(locationState.message);
  }, [locationState?.message]);

  // La sesión se cerró sin que la persona lo pidiera (caducó o se cerró desde otro sitio): se le
  // dice por qué está aquí, y el aviso se queda hasta que entra.
  const [sessionClosed] = useState(() => returnPath.lostSession());

  // Limpiar mensaje de éxito después de 10 segundos
  useEffect(() => {
    if (successMessage) {
      const timer = setTimeout(() => {
        setSuccessMessage(undefined);
      }, 10000);
      return () => clearTimeout(timer);
    }
  }, [successMessage]);

  const [loginData, setLoginData] = useState<LoginData>({
    email: '',
    password: '',
  });

  const [registerData, setRegisterData] = useState<RegisterData>({
    username: '',
    email: '',
    password: '',
  });

  const [showPasswords, setShowPasswords] = useState({
    loginPassword: false,
    registerPassword: false,
  });

  const [error, setError] = useState<string>('');
  const [formMode, setFormMode] = useState<'login' | 'register'>(() =>
    new URLSearchParams(location.search).get('mode') === 'register' ? 'register' : 'login'
  );
  // Con la contraseña aceptada, lo que deja terminar con el código
  const [ticket, setTicket] = useState<string>();
  const submitting = useRef(false);
  const [busy, setBusy] = useState(false);
  // Irse de esta pantalla cancela la entrada que esté en curso
  const leave = useRef(new AbortController());
  useEffect(() => {
    leave.current = new AbortController();
    return () => leave.current.abort();
  }, []);

  const [withPasskey, setWithPasskey] = useState(false);
  useEffect(() => {
    if (!canUsePasskeys()) return;
    let active = true;
    void passkeysOn().then(on => active && setWithPasskey(on));
    return () => {
      active = false;
    };
  }, []);

  const switchToRegister = (e: React.MouseEvent) => {
    e.preventDefault();
    setFormMode('register');
    setError('');
    setShowPasswords({ loginPassword: false, registerPassword: false });
  };

  const switchToLogin = (e: React.MouseEvent) => {
    e.preventDefault();
    setFormMode('login');
    setError('');
    setShowPasswords({ loginPassword: false, registerPassword: false });
  };

  const handleLoginChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setLoginData({
      ...loginData,
      [e.target.name]: e.target.value,
    });
  };

  const handleRegisterChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setRegisterData({
      ...registerData,
      [e.target.name]: e.target.value,
    });
  };

  const enter = async (
    open: (signal: AbortSignal) => ReturnType<typeof authService.enterWithPasskey>,
    { signal } = leave.current
  ) => {
    const response = await open(signal);
    if (signal.aborted) return;
    if (response && response.token && response.user) {
      // Sincronizar AuthContext (fuente de verdad) tras el login.
      setToken(response.token);
      setUser(response.user);
      navigate(returnPath.take(response.user.id), { replace: true });
    }
  };

  const submitLogin = async (open: Parameters<typeof enter>[0]) => {
    if (submitting.current) return;
    setError('');

    submitting.current = true;
    setBusy(true);
    const attempt = leave.current;
    try {
      await enter(open, attempt);
    } catch (error: unknown) {
      if (attempt.signal.aborted) return;
      if (error instanceof EntryError && error.ticket) {
        setTicket(error.ticket);
        setLoginData(now => ({ ...now, password: '' }));
        return;
      }
      if (error instanceof EntryError && error.code === 'SECOND_STEP_EXPIRED') setTicket(undefined);
      console.error('Error en el login:');
      const errorMessage = error instanceof Error ? error.message : 'Error en el inicio de sesión';
      setError(errorMessage);
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  };

  const handleLogin = (e: React.FormEvent) => {
    e.preventDefault();
    void submitLogin(signal => authService.login(loginData, signal));
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting.current) return;
    setError('');

    // Lo que falta ya lo detalla la lista de requisitos, debajo del campo
    if (!isValidPassword(registerData.password)) {
      setError('La contraseña no cumple los requisitos');
      return;
    }

    submitting.current = true;
    setBusy(true);
    try {
      const session = sessionVersion();
      const { email, password } = registerData;
      const response = await authService.register(registerData);
      if (leave.current.signal.aborted) return;
      if (response) {
        // Si otra pestaña ha iniciado sesión mientras tanto, no se pisa
        if (sessionVersion() === session) {
          try {
            await enter(signal => authService.login({ email, password }, signal));
            return;
          } catch {
            if (leave.current.signal.aborted) return;
            // La cuenta ya existe: se pide entrar a mano, con el correo puesto
          }
        }
        setSuccessMessage('Registro exitoso');
        setLoginData({ email, password: '' });
        setRegisterData({
          username: '',
          email: '',
          password: '',
        });
        setFormMode('login');
      }
    } catch (error: unknown) {
      console.error('Error en el registro:');
      const errorMessage = error instanceof Error ? error.message : 'Error en el registro';
      setError(errorMessage);
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  };

  const passwordToggle = (field: 'loginPassword' | 'registerPassword') => (
    <button
      type="button"
      className="login-password-toggle"
      onClick={() => setShowPasswords(prev => ({ ...prev, [field]: !prev[field] }))}
      aria-label={showPasswords[field] ? 'Ocultar contraseña' : 'Mostrar contraseña'}
      aria-pressed={showPasswords[field]}
    >
      {showPasswords[field] ? <AiOutlineEyeInvisible /> : <AiOutlineEye />}
    </button>
  );

  const errorMessage = error && (
    <div role="alert" className="error-message">
      {error}
    </div>
  );

  if (ticket)
    return (
      <div className="login-container">
        <div className="wrapper auth-panel">
          <SecondStepEntry
            busy={busy}
            error={errorMessage}
            onSubmit={code =>
              submitLogin(signal => authService.finishSecondStep(ticket, code, signal))
            }
            onBack={() => {
              leave.current.abort();
              leave.current = new AbortController();
              setTicket(undefined);
              setError('');
            }}
          />
        </div>
      </div>
    );

  return (
    <div className="login-container">
      {successMessage && (
        <div role="status" className="success-message">
          {successMessage}
        </div>
      )}

      {sessionClosed && formMode === 'login' && (
        <div role="status" className="session-notice">
          <strong>Tu sesión se ha cerrado.</strong> Entra de nuevo y seguirás donde estabas.
        </div>
      )}

      <div className={`wrapper auth-panel${formMode === 'register' ? ' active' : ''}`}>
        <div className="form-box login" hidden={formMode !== 'login'}>
          {formMode === 'login' ? <h1>Inicio de Sesión</h1> : <h2>Inicio de Sesión</h2>}
          <form onSubmit={handleLogin}>
            <div className="input-box">
              <label htmlFor="login-email">Email</label>
              <input
                id="login-email"
                type="email"
                name="email"
                autoComplete="email"
                value={loginData.email}
                onChange={handleLoginChange}
                required
              />
            </div>

            <div className="input-box password-field">
              <label htmlFor="login-password">Contraseña</label>
              <input
                id="login-password"
                type={showPasswords.loginPassword ? 'text' : 'password'}
                name="password"
                autoComplete="current-password"
                value={loginData.password}
                onChange={handleLoginChange}
                required
              />
              {passwordToggle('loginPassword')}
            </div>

            {errorMessage}

            <button type="submit" disabled={busy} aria-busy={busy} className="btn btn-primary">
              Iniciar Sesión
            </button>
            {withPasskey && (
              <button
                type="button"
                disabled={busy}
                className="btn passkey-button"
                onClick={() => void submitLogin(authService.enterWithPasskey)}
              >
                Entrar con passkey
              </button>
            )}

            <div className="linkTxt">
              <p>
                ¿No tienes cuenta?{' '}
                <button type="button" className="register-link" onClick={switchToRegister}>
                  Regístrate
                </button>
              </p>
              <Link to="/forgot-password">¿Olvidaste tu contraseña?</Link>
            </div>
          </form>
        </div>

        <div className="form-box register" hidden={formMode !== 'register'}>
          {formMode === 'register' ? <h1>Registro</h1> : <h2>Registro</h2>}
          <form onSubmit={handleRegister}>
            <div className="input-box">
              <label htmlFor="register-username">Usuario</label>
              <input
                id="register-username"
                type="text"
                name="username"
                autoComplete="username"
                value={registerData.username}
                onChange={handleRegisterChange}
                required
              />
            </div>

            <div className="input-box">
              <label htmlFor="register-email">Email</label>
              <input
                id="register-email"
                type="email"
                name="email"
                autoComplete="email"
                value={registerData.email}
                onChange={handleRegisterChange}
                required
              />
            </div>

            <div className="input-box password-field">
              <label htmlFor="register-password">Contraseña</label>
              <input
                id="register-password"
                type={showPasswords.registerPassword ? 'text' : 'password'}
                name="password"
                autoComplete="new-password"
                value={registerData.password}
                onChange={handleRegisterChange}
                required
              />
              {passwordToggle('registerPassword')}
            </div>

            <PasswordStrengthIndicator
              password={registerData.password}
              show={registerData.password.length > 0}
            />

            {errorMessage}

            <button type="submit" disabled={busy} aria-busy={busy} className="btn btn-primary">
              Registrarse
            </button>

            <div className="linkTxt">
              <p>
                ¿Ya tienes cuenta?{' '}
                <button type="button" className="login-link" onClick={switchToLogin}>
                  Iniciar Sesión
                </button>
              </p>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
};

export default Login;
