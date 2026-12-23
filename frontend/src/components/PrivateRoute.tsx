import React, { useEffect, useRef } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { returnPath } from '../services/returnPath';

interface PrivateRouteProps {
  children: React.ReactNode;
}

const PrivateRoute: React.FC<PrivateRouteProps> = ({ children }) => {
  const { isAuthenticated, loading, user } = useAuth();
  const { pathname, search } = useLocation();
  // Quien ya estaba dentro y sale no tiene que volver aquí; quien llega con un enlace, sí.
  const wasInside = useRef(false);
  // Al recargar, la cuenta se conoce antes de saber si su sesión sigue viva.
  const account = useRef(user?.id);
  useEffect(() => {
    if (isAuthenticated) {
      account.current = user?.id;
      if (!loading) wasInside.current = true;
    } else if (!loading && !wasInside.current) returnPath.save(pathname + search, account.current);
  }, [isAuthenticated, loading, user?.id, pathname, search]);

  // Mientras corre el bootstrap silent refresh, no redirigir todavía.
  if (loading) {
    return (
      <div className="page-loader">
        <div className="loader-spinner" />
        <p>Cargando...</p>
      </div>
    );
  }

  return isAuthenticated ? <>{children}</> : <Navigate to="/login" replace />;
};

export default PrivateRoute;
