import React, { useState, useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { useNavigate, Link } from 'react-router-dom';
import api from '../services/api';
import { closeSession } from '../services/sessionLifecycle';
import { getResetToken, clearResetToken } from '../services/resetToken';
import '../styles/pwrecovery.css';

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
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [message, setMessage] = useState('');
  const [isSuccess, setIsSuccess] = useState(false);
  const [isValidToken, setIsValidToken] = useState(true);
  const [isLoading, setIsLoading] = useState(true);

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
      const response = await api.post('/password/reset', {
        token,
        newPassword: data.newPassword,
      });
      clearResetToken();
      closeSession();

      setIsSuccess(true);
      setMessage(response.data.message);

      // Redireccionar al login después de 3 segundos
      setTimeout(() => {
        navigate('/login', {
          state: {
            message: 'Contraseña actualizada correctamente. Inicia sesión con tu nueva contraseña.',
          },
        });
      }, 3000);
    } catch (error: unknown) {
      setIsSuccess(false);
      const response = (error as { response?: { status?: number; data?: { code?: unknown } } })
        .response;
      const status = response?.status;
      if (status === 400 && response?.data?.code === 'RESET_INVALID') {
        clearResetToken();
        setIsValidToken(false);
        setMessage('');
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
      <div className="password-recovery-container">
        <div className="loading-indicator">Verificando enlace...</div>
      </div>
    );
  }

  if (validationFailure) {
    return (
      <div className="password-recovery-container">
        <p role="alert">{validationFailure}</p>
        <button onClick={() => setValidationAttempt(value => value + 1)}>Reintentar</button>
      </div>
    );
  }

  if (!isValidToken) {
    return (
      <div className="password-recovery-container">
        <h1>Enlace inválido</h1>
        <div className="alert alert-error">
          <span>⚠</span>
          El enlace es inválido o ha expirado. Por favor solicita un nuevo enlace.
        </div>
        <button onClick={() => navigate('/forgot-password')} className="recovery-button">
          Solicitar nuevo enlace
        </button>

        <div className="back-to-login">
          <Link to="/login">
            <span>←</span> Volver al inicio de sesión
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="password-recovery-container">
      <h1>Crear nueva contraseña</h1>

      {message && (
        <div className={`alert ${isSuccess ? 'alert-success' : 'alert-error'}`}>
          {isSuccess && <span>✓</span>}
          {!isSuccess && <span>⚠</span>}
          {message}
        </div>
      )}

      {!isSuccess && (
        <form className="password-recovery-form" onSubmit={handleSubmit(onSubmit)}>
          <div className="form-group">
            <label htmlFor="newPassword">Nueva contraseña</label>
            <input
              id="newPassword"
              type="password"
              placeholder="Ingresa tu nueva contraseña"
              {...register('newPassword', {
                required: 'La contraseña es requerida',
                minLength: {
                  value: 8,
                  message: 'La contraseña debe tener al menos 8 caracteres',
                },
                validate: {
                  uppercase: value =>
                    /[A-Z]/.test(value) ||
                    'La contraseña debe incluir al menos una letra mayúscula',
                  lowercase: value =>
                    /[a-z]/.test(value) ||
                    'La contraseña debe incluir al menos una letra minúscula',
                  digit: value =>
                    /[0-9]/.test(value) || 'La contraseña debe incluir al menos un número',
                },
              })}
            />
            {errors.newPassword && <span className="error">{errors.newPassword.message}</span>}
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

          <button type="submit" className="recovery-button" disabled={isSubmitting}>
            {isSubmitting ? 'Actualizando...' : 'Actualizar contraseña'}
          </button>
        </form>
      )}

      {isSuccess && <div className="loading-indicator">Redireccionando al inicio de sesión...</div>}
    </div>
  );
};

export default ResetPassword;
