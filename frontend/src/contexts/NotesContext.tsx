import React, { createContext, ReactNode, useContext } from 'react';
import type { InboxActions } from '../hooks/useInbox';
import { Group, Note } from '../types';

/** Lo que necesita una tarjeta de la lista para actuar sobre su nota. */
interface NotesContextType {
  markedNotes: string[];
  activeGroup: string;
  groups: Group[];
  openNote: (id: string) => void;
  /** Mueve la nota a la papelera; la tarjeta no pregunta. */
  handleDeleteNote: (id: string) => Promise<unknown>;
  handleToggleMark: (id: string) => Promise<void>;
  handleTogglePin: (id: string) => Promise<void>;
  handleExportNote: (format: string, noteId: string) => void;
  sharingNoteId: string | null;
  setSharingNoteId: (id: string | null) => void;
  /** Todas las notas propias, para juntar con una de ellas lo de la bandeja. */
  notes?: Note[];
  inbox?: InboxActions;
}

const NotesContext = createContext<NotesContextType | undefined>(undefined);

interface NotesProviderProps {
  children: ReactNode;
  value: NotesContextType;
}

export const NotesProvider: React.FC<NotesProviderProps> = ({ children, value }) => (
  <NotesContext.Provider value={value}>{children}</NotesContext.Provider>
);

export const useNotesContext = (): NotesContextType => {
  const context = useContext(NotesContext);
  if (!context) {
    throw new Error('useNotesContext must be used within a NotesProvider');
  }
  return context;
};

export default NotesContext;
