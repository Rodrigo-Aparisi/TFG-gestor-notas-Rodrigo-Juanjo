import { CODE_MESSAGES, getErrorCode } from '../utils/errorMessages';
import React, { useState, useEffect, startTransition } from 'react';
import { useForm } from 'react-hook-form';
import { useNavigate, Link } from 'react-router-dom';
import api from '../services/api';
import { passkeysOn } from '../services/passkeySupport';
import { closeSession } from '../services/sessionLifecycle';
import { getResetToken, clearResetToken } from '../services/resetToken';
import { hasMinLength } from '../utils/password';
import PasswordStrengthIndicator from '../components/Auth/PasswordStrengthIndicator';
import '../styles/auth.css';

type FormData = {
  newPassword: string;
  confirmPassword: string;
};

const ResetPassword: React.FC = () => {
  const [token] = useState(getResetToken);
  const [validationFailure, setValidationFailure] = useState('');
  const [validationAttempt, setValidationAttempt] = useState(0);
  const navigate = useNavigate();
  const {
    register,
    handleSubmit,
    formState: { errors },
    watch,
  } = useForm<FormData>();
  const newPassword = watch('newPassword') ?? '';
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [message, setMessage] = useState('');
  const [isValidToken, setIsValidToken] = useState(true);
  const [isLoading, setIsLoading] = useState(true);

  const [withPasskeys, setWithPasskeys] = useState(false);
  useEffect(() => {
    let active = true;
    void passkeysOn().then(on => active && setWithPasskeys(on));
    return () => {
      active = false;
    };
  }, []);

  // Verificar validez del token al cargar
  useEffect(() => {
    let active = true;
    setIsLoading(true);
    setValidationFailure('');
    const validateToken = async () => {
      try {
        if (!token) {
          if (active) setIsValidToken(false);
          return;
        }
        const response = await api.post('/password/validate-token', { token });
        if (active) setIsValidToken(response.data.valid === true);
      } catch (error: unknown) {
        if (!active) return;
        const status = (error as { response?: { status?: number } }).response?.status;
        if (status === 400) {
          clearResetToken();
          setIsValidToken(false);
        } else {
          setValidationFailure(
            status === 429
              ? 'Demasiados intentos. Espera antes de reintentar.'
              : 'No se pudo comprobar el enlace. Inténtalo de nuevo.'
          );
        }
      } finally {
        if (active) setIsLoading(false);
      }
    };

    void validateToken();
    return () => {
      active = false;
    };
  }, [token, validationAttempt]);

  const onSubmit = async (data: FormData) => {
    setIsSubmitting(true);
    try {
      await api.post('/password/reset', {
        token,
        newPassword: data.newPassword,
      });
      clearResetToken();
      // El cierre local es síncrono; React publica sesión y ruta en la misma transición.
      startTransition(() => {
        closeSession();
        navigate('/login', {
          replace: true,
          state: { message: 'Contraseña actualizada. Inicia sesión de nuevo.' },
        });
      });
    } catch (error: unknown) {
      const response = (error as { response?: { status?: number; data?: { code?: unknown } } })
        .response;
      const status = response?.status;
      if (status === 400 && getErrorCode(error) === 'RESET_INVALID') {
        clearResetToken();
        setIsValidToken(false);
        setMessage('');
      } else if (status === 400 && getErrorCode(error) === 'PASSWORD_UNCHANGED') {
        setMessage(CODE_MESSAGES.PASSWORD_UNCHANGED);
      } else if (status === 400) {
        setMessage(
          'La contraseña debe tener al menos 8 caracteres e incluir una mayúscula, una minúscula y un número.'
        );
      } else {
        setMessage(
          status === 429
            ? 'Demasiados intentos. Espera antes de reintentar.'
            : 'No se pudo restablecer la contraseña. Inténtalo de nuevo.'
        );
      }
      setIsSubmitting(false);
    }
  };

  if (isLoading) {
    return (
      <div className="password-recovery-container auth-panel">
        <h1>Restablecer contraseña</h1>
        <div className="loading-indicator">Verificando enlace...</div>
      </div>
    );
  }

  if (validationFailure) {
    return (
      <div className="password-recovery-container auth-panel">
        <h1>Restablecer contraseña</h1>
        <p role="alert">{validationFailure}</p>
        <button
          className="btn btn-primary"
          onClick={() => setValidationAttempt(value => value + 1)}
        >
          Reintentar
        </button>
      </div>
    );
  }

  if (!isValidToken) {
    return (
      <div className="password-recovery-container auth-panel">
        <h1>Enlace inválido</h1>
        <div role="alert" className="alert alert-error">
          El enlace es inválido o ha expirado. Por favor solicita un nuevo enlace.
        </div>
        <button
          onClick={() => navigate('/forgot-password')}
          className="btn btn-primary recovery-button"
        >
          Solicitar nuevo enlace
        </button>

        <div className="back-to-login">
          <Link to="/login">Volver al inicio de sesión</Link>
        </div>
      </div>
    );
  }

  return (
    <div className="password-recovery-container auth-panel">
      <h1>Crear nueva contraseña</h1>

      {message && (
        <div role="alert" className="alert alert-error">
          {message}
        </div>
      )}

      <form className="password-recovery-form" onSubmit={handleSubmit(onSubmit)}>
        <div className="form-group">
          <label htmlFor="newPassword">Nueva contraseña</label>
          <input
            id="newPassword"
            type="password"
            placeholder="Ingresa tu nueva contraseña"
            aria-describedby={withPasskeys ? 'reset-passkeys-warning' : undefined}
            {...register('newPassword', {
              required: 'La contraseña es requerida',
              validate: {
                length: value =>
                  hasMinLength(value) || 'La contraseña debe tener al menos 8 caracteres',
                uppercase: value =>
                  /[A-Z]/.test(value) || 'La contraseña debe incluir al menos una letra mayúscula',
                lowercase: value =>
                  /[a-z]/.test(value) || 'La contraseña debe incluir al menos una letra minúscula',
                digit: value =>
                  /[0-9]/.test(value) || 'La contraseña debe incluir al menos un número',
              },
            })}
          />
          {errors.newPassword && <span className="error">{errors.newPassword.message}</span>}
          <PasswordStrengthIndicator password={newPassword} show={newPassword.length > 0} />
          {withPasskeys && (
            <p id="reset-passkeys-warning">
              Al cambiarla se quitarán las passkeys de tu cuenta. Podrás añadirlas otra vez en
              Ajustes.
            </p>
          )}
        </div>

        <div className="form-group">
          <label htmlFor="confirmPassword">Confirmar contraseña</label>
          <input
            id="confirmPassword"
            type="password"
            placeholder="Confirma tu nueva contraseña"
            {...register('confirmPassword', {
              required: 'Confirma tu contraseña',
              validate: value => value === watch('newPassword') || 'Las contraseñas no coinciden',
            })}
          />
          {errors.confirmPassword && (
            <span className="error">{errors.confirmPassword.message}</span>
          )}
        </div>

        <button type="submit" className="btn btn-primary recovery-button" disabled={isSubmitting}>
          {isSubmitting ? 'Actualizando...' : 'Actualizar contraseña'}
        </button>
      </form>
    </div>
  );
};

export default ResetPassword;
