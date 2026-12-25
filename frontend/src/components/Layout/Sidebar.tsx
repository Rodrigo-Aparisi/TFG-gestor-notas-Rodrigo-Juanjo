import { Link } from 'react-router-dom';
import { AiOutlineUser } from 'react-icons/ai';
import {
  FaBell,
  FaBolt,
  FaCalendarDay,
  FaCalendarWeek,
  FaClone,
  FaMobileAlt,
  FaPlus,
  FaStickyNote,
  FaMagic,
  FaTrash,
  FaUsers,
  FaInbox,
} from 'react-icons/fa';
import { useHold } from '../../hooks/useHold';
import { usePhone } from '../../hooks/usePhone';
import { usePush } from '../../hooks/usePush';
import { installed } from '../../services/offline/phone';
import { useAuth } from '../../contexts/AuthContext';
import { useFolders } from '../../contexts/FoldersContext';
import { useProposals } from '../../contexts/ProposalsContext';
import { useProfileImage } from '../../hooks/useProfileImage';
import { FolderMenu, ownFolders } from '../Notes/FolderMenu';
import { FoldersStatus } from '../Notes/FoldersStatus';
import { PrivateImage } from '../PrivateImage';
import type { BarProps } from './Navigation';

/** La barra lateral del ordenador: tus notas y carpetas, lo compartido y tu cuenta. */
export function Sidebar({ page, onNewNote, onHoldNew, week }: BarProps) {
  const hold = useHold(onNewNote, onHoldNew);
  const { user } = useAuth();
  const { groups, activeGroup, newFolder } = useFolders();
  const { profileImageUrl, imageLoaded, imageError } = useProfileImage();
  const { mode } = usePhone();
  const { waiting = [], done, mine = [] } = useProposals();
  const { status } = usePush();
  const pushHere = !['unknown', 'unavailable', 'unsupported'].includes(status);
  const own = ownFolders(groups);
  const current = (here: boolean) => (here ? 'page' : undefined);

  return (
    <nav className="sidebar" aria-label="Principal">
      <Link to="/" className="sidebar-logo" aria-label="Ir a la página principal">
        <img src="/sandalias_aladas.svg" alt="" />
        <span>Olympus Scribe</span>
      </Link>
      <button type="button" className="btn-primary sidebar-new" {...hold}>
        <FaPlus aria-hidden />
        Nueva nota
      </button>

      <Link to="/day" className="nav-item" aria-current={current(page.startsWith('/day'))}>
        <FaCalendarDay aria-hidden />
        <span className="nav-name">Hoy</span>
      </Link>
      <Link
        to="/notes"
        className="nav-item"
        aria-current={current(page === '/notes' && activeGroup === 'main')}
      >
        <FaStickyNote aria-hidden />
        <span className="nav-name">Todas las notas</span>
      </Link>
      <Link
        to="/notes?group=inbox"
        className="nav-item"
        aria-current={current(page === '/notes' && activeGroup === 'inbox')}
      >
        <FaInbox aria-hidden />
        <span className="nav-name">Bandeja</span>
      </Link>
      <Link to="/templates" className="nav-item" aria-current={current(page === '/templates')}>
        <FaClone aria-hidden />
        <span className="nav-name">Plantillas</span>
      </Link>

      <div className="sidebar-section">
        <h2>Carpetas</h2>
        <button
          type="button"
          className="sidebar-add"
          aria-label="Nueva carpeta"
          title="Nueva carpeta"
          onClick={newFolder}
        >
          <FaPlus aria-hidden />
        </button>
      </div>
      <FoldersStatus />
      {own.length > 0 && (
        <ul className="sidebar-folders" aria-label="Carpetas de notas">
          {own.map(folder => (
            <li key={folder.id}>
              <Link
                to={`/notes?group=${encodeURIComponent(folder.id)}`}
                className="nav-item"
                aria-current={current(activeGroup === folder.id)}
              >
                <span className="nav-dot" style={{ backgroundColor: folder.color }} />
                <span className="nav-name" title={folder.name}>
                  {folder.name}
                </span>
              </Link>
              <FolderMenu folder={folder} />
            </li>
          ))}
        </ul>
      )}

      <div className="sidebar-rest">
        <Link to="/groups" className="nav-item" aria-current={current(page === '/groups')}>
          <FaUsers aria-hidden />
          <span className="nav-name">Compartido</span>
        </Link>
        <Link
          to="/reminders"
          className="nav-item"
          aria-current={current(page === '/reminders' && !week)}
        >
          <FaBell aria-hidden />
          <span className="nav-name">Recordatorios</span>
        </Link>
        <Link to="/reminders?view=semana" className="nav-item" aria-current={current(week)}>
          <FaCalendarWeek aria-hidden />
          <span className="nav-name">Semana</span>
        </Link>
        {waiting.length + done.length + mine.length > 0 && (
          <Link
            to="/proposals"
            className="nav-item"
            aria-current={current(page === '/proposals')}
            aria-label={
              waiting.length
                ? `Propuestas, ${waiting.length} ${waiting.length === 1 ? 'espera' : 'esperan'}`
                : undefined
            }
          >
            <FaMagic aria-hidden />
            <span className="nav-name">Propuestas</span>
            {waiting.length > 0 && <b className="nav-waiting">{waiting.length}</b>}
          </Link>
        )}
        <Link to="/trash" className="nav-item" aria-current={current(page === '/trash')}>
          <FaTrash aria-hidden />
          <span className="nav-name">Papelera</span>
        </Link>
        {installed() && (
          <Link
            to="/quick-capture"
            className="nav-item"
            aria-current={current(page === '/quick-capture')}
          >
            <FaBolt aria-hidden />
            <span className="nav-name">Captura rápida</span>
          </Link>
        )}
        {(mode === 'on' || installed() || pushHere) && (
          <Link to="/phone" className="nav-item" aria-current={current(page === '/phone')}>
            <FaMobileAlt aria-hidden />
            <span className="nav-name">En este dispositivo</span>
          </Link>
        )}
      </div>

      <Link
        to="/settings"
        className="nav-item sidebar-account"
        aria-label="Mi cuenta"
        title={user?.username}
        aria-current={current(page === '/settings')}
      >
        {profileImageUrl && !imageError ? (
          <PrivateImage
            src={profileImageUrl}
            alt=""
            className={`header-profile-image ${imageLoaded ? 'loaded' : ''}`}
          />
        ) : (
          <AiOutlineUser aria-hidden />
        )}
        <span className="nav-account">
          <span>Mi cuenta</span>
          <span className="user-name">{user?.username}</span>
        </span>
      </Link>
    </nav>
  );
}
