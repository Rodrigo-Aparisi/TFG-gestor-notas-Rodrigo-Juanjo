import { useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { FaCalendarDay, FaPlus } from 'react-icons/fa';
import { useFolders } from '../../contexts/FoldersContext';
import { ownFolders } from './FolderMenu';
import { FoldersStatus } from './FoldersStatus';

/** Las carpetas en el móvil: una tira sobre las notas que se desliza con el dedo. */
export function FolderStrip({ captured = 0 }: { captured?: number }) {
  const { groups, activeGroup, newFolder } = useFolders();
  const own = ownFolders(groups);
  const strip = useRef<HTMLElement>(null);
  // La carpeta abierta, a la vista aunque esté al final de la tira.
  useEffect(() => {
    const chosen = strip.current?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!strip.current || !chosen) return;
    // Si la elegida ya se ve entera desde el principio, la fila no se mueve: no se corta la primera.
    const fits = chosen.offsetLeft + chosen.offsetWidth <= strip.current.clientWidth;
    strip.current.scrollLeft = fits
      ? 0
      : chosen.offsetLeft - (strip.current.clientWidth - chosen.offsetWidth) / 2;
  }, [activeGroup, own.length]);

  return (
    <nav ref={strip} className="folder-strip" aria-label="Carpetas">
      <Link to="/day" className="today-pill">
        <FaCalendarDay aria-hidden />
        Hoy
      </Link>
      <Link to="/notes?group=inbox" aria-current={activeGroup === 'inbox' ? 'page' : undefined}>
        Bandeja
        {captured > 0 && <span className="inbox-count">{captured}</span>}
      </Link>
      <Link to="/notes" aria-current={activeGroup === 'main' ? 'page' : undefined}>
        Todas
      </Link>
      {own.map(folder => (
        <Link
          key={folder.id}
          to={`/notes?group=${encodeURIComponent(folder.id)}`}
          aria-current={activeGroup === folder.id ? 'page' : undefined}
        >
          <span className="nav-dot" style={{ backgroundColor: folder.color }} />
          <span className="nav-name">{folder.name}</span>
        </Link>
      ))}
      <FoldersStatus />
      <button type="button" aria-label="Nueva carpeta" title="Nueva carpeta" onClick={newFolder}>
        <FaPlus aria-hidden />
      </button>
    </nav>
  );
}
