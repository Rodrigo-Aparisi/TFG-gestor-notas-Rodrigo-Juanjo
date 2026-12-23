import React from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';

/** La cabecera de las páginas sin sesión. Con sesión se usa `Navigation`. */
const Header: React.FC = () => {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  return (
    <header className="header" role="banner">
      <nav aria-label="Navegación principal">
        <div className="nav-left">
          <Link to="/" className="logo" aria-label="Ir a la página principal">
            <img src="/sandalias_aladas.svg" alt="Sandalias aladas" className="logo-image" />
            <span className="logo-text">Olympus Scribe</span>
          </Link>
        </div>
        <div className="auth-container">
          {pathname !== '/login' && (
            <button
              onClick={() => navigate('/login')}
              className="btn-primary login-button"
              type="button"
            >
              Iniciar Sesión
            </button>
          )}
        </div>
      </nav>
    </header>
  );
};

export default Header;
