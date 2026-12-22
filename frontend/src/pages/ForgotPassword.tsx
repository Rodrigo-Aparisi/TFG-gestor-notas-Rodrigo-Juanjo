import { getFriendlyErrorMessage } from '../utils/errorMessages';
import React, { useState } from 'react';
import { useForm } from 'react-hook-form';
import api from '../services/api';
import '../styles/auth.css';
import { Link } from 'react-router-dom';

type FormData = {
  email: string;
};

const ForgotPassword: React.FC = () => {
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<FormData>();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [message, setMessage] = useState('');
  const [isSuccess, setIsSuccess] = useState(false);

  const onSubmit = async (data: FormData) => {
    setIsSubmitting(true);
    try {
      const response = await api.post('/password/request-reset', data);
      setIsSuccess(true);
      setMessage(response.data.message);
    } catch (error: unknown) {
      setIsSuccess(false);
      setMessage(getFriendlyErrorMessage(error, 'Error al procesar tu solicitud'));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="password-recovery-container auth-panel">
      <h1>Recuperar contraseña</h1>

      {message && (
        <div
          role={isSuccess ? 'status' : 'alert'}
          className={`alert ${isSuccess ? 'alert-success' : 'alert-error'}`}
        >
          {message}
        </div>
      )}

      {!isSuccess && (
        <form className="password-recovery-form" onSubmit={handleSubmit(onSubmit)}>
          <div className="form-group">
            <label htmlFor="email">Correo electrónico</label>
            <input
              id="email"
              type="email"
              placeholder="Ingresa tu correo electrónico"
              {...register('email', {
                required: 'El correo electrónico es requerido',
                pattern: {
                  value: /^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$/i,
                  message: 'Correo electrónico inválido',
                },
              })}
            />
            {errors.email && <span className="error">{errors.email.message}</span>}
          </div>

          <button type="submit" className="btn btn-primary recovery-button" disabled={isSubmitting}>
            {isSubmitting ? 'Enviando...' : 'Enviar enlace de recuperación'}
          </button>
        </form>
      )}

      <div className="back-to-login">
        <Link to="/login">Volver al inicio de sesión</Link>
      </div>
    </div>
  );
};

export default ForgotPassword;
