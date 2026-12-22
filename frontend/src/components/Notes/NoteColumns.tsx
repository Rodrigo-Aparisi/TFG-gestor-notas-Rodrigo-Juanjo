import { ReactNode, useSyncExternalStore } from 'react';
import Masonry from 'react-masonry-css';
import { noteColumns } from '../../utils/noteColumns';

const subscribe = (onChange: () => void) => {
  window.addEventListener('resize', onChange);
  return () => window.removeEventListener('resize', onChange);
};

/** El corte más estrecho en el que cabe la ventana; si no cabe en ninguno, el valor por defecto. */
const columnsNow = () => {
  const cut = Object.keys(noteColumns)
    .map(Number)
    .filter(width => window.innerWidth <= width)
    .sort((a, b) => a - b)[0];
  return cut ? noteColumns[cut] : noteColumns.default;
};

/**
 * Tarjetas repartidas en columnas. Masonry recibe el número ya calculado: con la tabla de cortes
 * pinta primero el valor por defecto, y las notas aparecen en 5 columnas antes de ir a su sitio.
 */
export default function NoteColumns({ children }: { children: ReactNode }) {
  const columns = useSyncExternalStore(subscribe, columnsNow);
  return (
    <Masonry
      breakpointCols={columns}
      className="masonry-grid"
      columnClassName="masonry-grid_column"
    >
      {children}
    </Masonry>
  );
}
