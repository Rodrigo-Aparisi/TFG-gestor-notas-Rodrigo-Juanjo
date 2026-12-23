import { useFolders } from '../../contexts/FoldersContext';
import { ownFolders } from './FolderMenu';

/** Lo que hay que decir de las carpetas cuando aún no están, no llegaron o no hay ninguna. */
export function FoldersStatus() {
  const { groups, isLoading, loadError, fetchGroups } = useFolders();
  if (loadError)
    return (
      <div className="folders-status" role="alert">
        <p>{loadError}</p>
        <button type="button" aria-label="Reintentar carpetas" onClick={() => void fetchGroups()}>
          Reintentar
        </button>
      </div>
    );
  if (isLoading)
    return (
      <p role="status" className="sr-only" aria-label="Carga de carpetas">
        Cargando carpetas...
      </p>
    );
  return ownFolders(groups).length === 0 ? (
    <p className="folders-status quiet-text">No hay carpetas</p>
  ) : null;
}
