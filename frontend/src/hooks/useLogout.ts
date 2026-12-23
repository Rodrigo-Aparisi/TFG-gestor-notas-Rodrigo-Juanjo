import { useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';

/** Cierra la sesión y va a la entrada; si se cancela, no se mueve. */
export function useLogout() {
  const { logout } = useAuth();
  const navigate = useNavigate();
  // Hay que esperar: si se navega antes, la entrada aún ve la sesión y vuelve a las notas.
  return useCallback(async () => {
    if (await logout()) navigate('/login');
  }, [logout, navigate]);
}
