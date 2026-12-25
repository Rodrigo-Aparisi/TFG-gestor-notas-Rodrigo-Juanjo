import { Suspense, useState } from 'react';
import { lazyPage } from '../lazyPage';
import '../styles/notesImport.css';

// Con ella van los lectores de archivos: solo se descargan si se usa.
const ImportPanel = lazyPage(() => import('./ImportPanel'));

/** Traer las notas de Google Keep, Notion o Evernote. */
export function NotesImport() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <h3>Traer notas</h3>
      <p className="notes-import-text">
        Trae tus notas de Google Keep, Notion o Evernote desde el archivo que exportan. Antes de
        guardar verás qué entra y qué se queda fuera, y después podrás deshacerlo.
      </p>
      {open ? (
        <Suspense fallback={<p role="status">Cargando...</p>}>
          <ImportPanel />
        </Suspense>
      ) : (
        <button type="button" className="notes-import-button" onClick={() => setOpen(true)}>
          Traer notas de otra aplicación
        </button>
      )}
    </>
  );
}
