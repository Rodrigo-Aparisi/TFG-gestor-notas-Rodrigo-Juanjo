import React, { useMemo } from 'react';
import { hasMinLength } from '../../utils/password';

/**
 * PasswordStrengthIndicator - Componente de feedback visual para contraseñas
 *
 * Muestra en tiempo real si la contraseña cumple los requisitos de seguridad:
 * - Mínimo 8 caracteres
 * - Al menos una mayúscula
 * - Al menos una minúscula
 * - Al menos un número
 */

interface PasswordRequirement {
  label: string;
  met: boolean;
}

interface PasswordStrengthIndicatorProps {
  password: string;
  show?: boolean;
}

const PasswordStrengthIndicator: React.FC<PasswordStrengthIndicatorProps> = ({
  password,
  show = true,
}) => {
  const requirements: PasswordRequirement[] = useMemo(
    () => [
      {
        label: 'Mínimo 8 caracteres',
        met: hasMinLength(password),
      },
      {
        label: 'Al menos una mayúscula (A-Z)',
        met: /[A-Z]/.test(password),
      },
      {
        label: 'Al menos una minúscula (a-z)',
        met: /[a-z]/.test(password),
      },
      {
        label: 'Al menos un número (0-9)',
        met: /[0-9]/.test(password),
      },
    ],
    [password]
  );

  const allMet = requirements.every(req => req.met);
  const percentMet = (requirements.filter(req => req.met).length / requirements.length) * 100;

  if (!show) return null;

  return (
    <div className={`password-strength${allMet ? ' complete' : ''}`}>
      <div className="password-strength-bar">
        <div style={{ width: `${percentMet}%` }} />
      </div>

      <p className="password-strength-title">
        {allMet ? 'Contraseña válida' : 'Requisitos de seguridad:'}
      </p>
      {requirements.map(req => (
        <div key={req.label} className={`password-requirement${req.met ? ' met' : ''}`}>
          <span role="img" aria-label={req.met ? 'Cumplido' : 'Falta'}>
            {req.met ? '✓' : '○'}
          </span>
          <span>{req.label}</span>
        </div>
      ))}

      {!allMet && password.length > 0 && (
        <p className="password-strength-help">Completa todos los requisitos para continuar</p>
      )}
    </div>
  );
};

export default PasswordStrengthIndicator;
