import { PrivateImage } from '../PrivateImage';
import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useLocation, useNavigate, Link } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';
import { FaCalendar, FaUsers, FaBars } from 'react-icons/fa';
import { AiOutlineUser } from 'react-icons/ai';
import { BsStickyFill } from 'react-icons/bs';
import { IoCalendarOutline } from 'react-icons/io5';
import WeekViewPopup from '../Reminders/WeekViewPopup';
import { useClickOutside } from '../../hooks/useClickOutside';
import { useProfileImage } from '../../hooks/useProfileImage';

const Header: React.FC = () => {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  // La papelera es parte de las notas
  const currentPage = (...paths: string[]) => (paths.includes(pathname) ? 'page' : undefined);
  const { user, isAuthenticated, logout: authLogout } = useAuth();
  const { profileImageUrl, imageLoaded, imageError } = useProfileImage();
  const [showDropdown, setShowDropdown] = useState(false);
  const [showWeekView, setShowWeekView] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const menuContainerRef = useRef<HTMLDivElement>(null);

  // Hook para cerrar dropdown al hacer clic fuera
  const closeDropdown = useCallback(() => setShowDropdown(false), []);
  useClickOutside(menuContainerRef, closeDropdown, showDropdown);

  const triggerRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (showDropdown)
      menuContainerRef.current?.querySelector<HTMLButtonElement>('[role="menuitem"]')?.focus();
  }, [showDropdown]);
  const menuKeyDown = (event: React.KeyboardEvent) => {
    if (!showDropdown) return;
    event.stopPropagation();
    if (event.key === 'Escape' || event.key === 'Tab') {
      if (event.key === 'Escape') event.preventDefault();
      setShowDropdown(false);
      triggerRef.current?.focus();
      return;
    }
    const items = [
      ...(menuContainerRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? []),
    ];
    const index = items.indexOf(document.activeElement as HTMLButtonElement);
    const next = {
      ArrowDown: (index + 1) % items.length,
      ArrowUp: (index - 1 + items.length) % items.length,
      Home: 0,
      End: items.length - 1,
    }[event.key];
    if (next !== undefined) {
      event.preventDefault();
      items[next]?.focus();
    }
  };

  // Esperar al logout: si se navega antes, Login aún ve la sesión y vuelve a /notes
  const handleLogout = async () => {
    if (await authLogout()) navigate('/login');
  };

  const handleMenuClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    setShowDropdown(!showDropdown);
  };

  const handleWeekViewClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    setShowDropdown(false);
    setShowWeekView(true);
    // Si el menú móvil está abierto, cerrarlo al abrir la vista semanal
    if (mobileMenuOpen) {
      setMobileMenuOpen(false);
    }
  };

  // Función para manejar el clic en el botón de hamburguesa
  const toggleMobileMenu = (e: React.MouseEvent) => {
    e.stopPropagation();
    setMobileMenuOpen(!mobileMenuOpen);
  };

  return (
    <>
      <header className="header" role="banner">
        <nav aria-label="Navegación principal">
          <div className="nav-left">
            <Link to="/" className="logo" aria-label="Ir a la página principal">
              <img src="/sandalias_aladas.svg" alt="Sandalias aladas" className="logo-image" />
              <span className="logo-text">Olympus Scribe</span>
            </Link>

            {/* Botón de hamburguesa para móviles */}
            {isAuthenticated && (
              <button
                className="mobile-menu-toggle"
                onClick={toggleMobileMenu}
                aria-label="Abrir menú"
                aria-expanded={mobileMenuOpen}
              >
                <FaBars />
              </button>
            )}

            {isAuthenticated && (
              <div
                className={`nav-icons ${mobileMenuOpen ? 'mobile-active' : ''}`}
                onKeyDown={event => {
                  if (event.key === 'Escape' && mobileMenuOpen) {
                    event.preventDefault();
                    event.stopPropagation();
                    setMobileMenuOpen(false);
                    document.querySelector<HTMLButtonElement>('.mobile-menu-toggle')?.focus();
                  }
                }}
              >
                <button
                  className="icon-button"
                  onClick={() => {
                    navigate('/notes');
                    setMobileMenuOpen(false);
                  }}
                  aria-label="Ir a notas"
                  aria-current={currentPage('/notes', '/trash')}
                >
                  <BsStickyFill size={20} />
                  <span>Notas</span>
                </button>
                <button
                  className="icon-button"
                  onClick={() => {
                    navigate('/groups');
                    setMobileMenuOpen(false);
                  }}
                  aria-label="Ir a grupos"
                  aria-current={currentPage('/groups')}
                >
                  <FaUsers size={20} />
                  <span>Grupos</span>
                </button>
                <button
                  className="icon-button week-view-button"
                  onClick={e => {
                    handleWeekViewClick(e);
                    setMobileMenuOpen(false);
                  }}
                  aria-label="Vista semanal"
                  aria-expanded={showWeekView}
                >
                  <IoCalendarOutline size={20} />
                  <span>Vista Semanal</span>
                </button>
                <button
                  className="icon-button"
                  onClick={() => {
                    navigate('/reminders');
                    setMobileMenuOpen(false);
                  }}
                  aria-label="Ir a recordatorios"
                  aria-current={currentPage('/reminders')}
                >
                  <FaCalendar />
                  <span>Recordatorios</span>
                </button>
              </div>
            )}
          </div>
          <div className="auth-container">
            {isAuthenticated && user ? (
              <div
                ref={menuContainerRef}
                onKeyDown={menuKeyDown}
                className={`user-menu-container ${showDropdown ? 'active' : ''}`}
              >
                <button
                  type="button"
                  className="user-menu-trigger"
                  ref={triggerRef}
                  onClick={handleMenuClick}
                  aria-haspopup="menu"
                  aria-expanded={showDropdown}
                  aria-label="Menú de usuario"
                  aria-controls="user-dropdown"
                >
                  <div className="user-menu-icon">
                    {profileImageUrl && !imageError ? (
                      <PrivateImage
                        src={profileImageUrl}
                        alt={user?.username || 'Foto de perfil'}
                        className={`header-profile-image ${imageLoaded ? 'loaded' : ''}`}
                      />
                    ) : (
                      <AiOutlineUser size={24} />
                    )}
                  </div>

                  <span className="user-name">{user.username}</span>
                </button>
                <div
                  className={`dropdown-menu ${showDropdown ? 'show' : ''}`}
                  id="user-dropdown"
                  hidden={!showDropdown}
                  role="menu"
                  aria-label="Opciones de usuario"
                >
                  <button
                    type="button"
                    role="menuitem"
                    tabIndex={-1}
                    onClick={() => {
                      navigate('/settings');
                      setShowDropdown(false);
                    }}
                  >
                    Configuración
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    tabIndex={-1}
                    onClick={() => {
                      handleLogout();
                      setShowDropdown(false);
                    }}
                  >
                    Cerrar Sesión
                  </button>
                </div>
              </div>
            ) : (
              pathname !== '/login' && (
                <button
                  onClick={() => navigate('/login')}
                  className="btn-primary login-button"
                  type="button"
                >
                  Iniciar Sesión
                </button>
              )
            )}
          </div>
        </nav>
      </header>

      {/* Popup de vista semanal fuera del header pero justo debajo de él */}
      {showWeekView && <WeekViewPopup onClose={() => setShowWeekView(false)} />}
    </>
  );
};

export default Header;
