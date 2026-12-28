import { PrivateImage } from '../components/PrivateImage';
import React, { useEffect } from 'react';
import '../styles/notes.css';
import { useNoteLinks } from '../hooks/useNoteLinks';
import { useNotes } from '../hooks/useNotes';
import { FaTrash } from 'react-icons/fa';
import NoteColumns from '../components/Notes/NoteColumns';
import { FormattedText } from '../components/FormattedText';
import { noteExcerpt, noteTitle } from '../utils/noteTitle';

const Trash: React.FC = () => {
  useNoteLinks();
  // Hooks personalizados
  const {
    trashNotes,
    isLoading,
    loadTrashNotes,
    trashError,
    handleDeleteNote,
    handleRestoreNote,
    handleEmptyTrash,
  } = useNotes();

  // Cargar las notas de la papelera cuando se monta el componente
  useEffect(() => {
    loadTrashNotes();
  }, [loadTrashNotes]);

  // Crear una versión simplificada de NotesGrid para la papelera
  const TrashNotesGrid = () => {
    if (trashNotes.length === 0) {
      return (
        <div className="no-notes">
          <p>No hay notas en la papelera</p>
          <p>Tus notas borradas se quedan aquí 30 días, por si las quieres de vuelta.</p>
        </div>
      );
    }

    return (
      <NoteColumns>
        {trashNotes.map(note => (
          <div key={note.id} className="note-card trash-note-card">
            <div className="note-content">
              <h3 className="font-semibold">{noteTitle(note)}</h3>
              <p className="note-text">
                <FormattedText text={noteExcerpt(note)} />
              </p>

              {note.images && note.images.length > 0 && (
                <div className="note-images">
                  {note.images.map((imageUrl, index) => (
                    <PrivateImage key={index} src={imageUrl} alt="Nota" className="note-image" />
                  ))}
                </div>
              )}
            </div>

            <div className="trash-note-footer">
              <span className="trash-note-date">
                {new Date(note.deleted_at || note.updated_at).toLocaleDateString()}
              </span>
              <div className="trash-note-actions">
                <button onClick={() => handleRestoreNote(note.id)} className="trash-button">
                  Restaurar
                </button>
                <button
                  onClick={() => handleDeleteNote(note.id)}
                  className="trash-button trash-button-danger btn-danger"
                >
                  Eliminar
                </button>
              </div>
            </div>
          </div>
        ))}
      </NoteColumns>
    );
  };

  // Vacía y ya cargada: sobran el aviso en rojo y un botón que no hace nada.
  const empty = !isLoading && !trashError && trashNotes.length === 0;

  return (
    <div className="notes-layout">
      {/* Contenido principal */}
      <div className="notes-main">
        {/* Encabezado de la papelera */}
        <h1 className="active-group-header">Papelera</h1>

        {!empty && (
          <div className="trash-notice">
            <div>
              <p className="trash-notice-expiry">
                Las notas que lleven más de 30 días en la papelera se eliminarán automáticamente.
              </p>
              <p>Al restaurar, la nota será privada. Tendrás que compartirla de nuevo.</p>
            </div>
            <button
              onClick={handleEmptyTrash}
              className="trash-button trash-button-danger btn-danger"
              disabled={trashNotes.length === 0}
            >
              <FaTrash />
              Vaciar papelera
            </button>
          </div>
        )}

        {/* Grid de notas en papelera */}
        {isLoading ? (
          <div className="flex justify-center mt-10">
            <div className="loader"></div>
          </div>
        ) : trashError ? (
          <div role="alert">
            <p>{trashError}</p>
            <button type="button" aria-label="Reintentar papelera" onClick={loadTrashNotes}>
              Reintentar
            </button>
          </div>
        ) : (
          <TrashNotesGrid />
        )}
      </div>
    </div>
  );
};

export default Trash;
