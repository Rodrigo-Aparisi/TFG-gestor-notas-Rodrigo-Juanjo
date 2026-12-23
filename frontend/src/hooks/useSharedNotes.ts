import { useState, useCallback, useEffect, useRef } from 'react';
import toast from 'react-hot-toast';
import { noteService } from '../services/api';
import { SharedNote } from '../types';
import { draftStore, DraftFields } from '../services/draftStore';
import { cancelPrint, exportAsPDF as exportAsPDFHelper } from '../utils/exportHelpers';
import { noteTitle } from '../utils/noteTitle';
import { getRequestErrorMessage } from '../utils/errorMessages';

export function useSharedNotes() {
  const [activeTab, setActiveTab] = useState<string>('my-notes');
  useEffect(() => () => cancelPrint(), [activeTab]);
  const [sharedNotes, setSharedNotes] = useState<SharedNote[]>([]);
  const hasSharedNotes = sharedNotes.length > 0;
  const requestVersion = useRef(0);
  const [isLoading, setIsLoading] = useState(true);

  const [loadError, setLoadError] = useState('');
  const inFlight = useRef(false);

  const loadSharedNotes = useCallback(async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    const version = ++requestVersion.current;
    setLoadError('');
    setIsLoading(true);
    try {
      const data = await noteService.getSharedNotes();
      if (version !== requestVersion.current) return;
      const rows = data.sharedNotes.map((note: SharedNote) => ({
        ...note,
        shared_note_id: note.id,
        id: note.id,
      }));
      setSharedNotes(rows);
    } catch {
      if (version === requestVersion.current)
        setLoadError('No se pudieron cargar las notas compartidas');
    } finally {
      inFlight.current = false;
      if (version === requestVersion.current) setIsLoading(false);
    }
  }, []);
  const checkSharedNotes = loadSharedNotes;
  const handleLeaveSharedNote = async (noteId: string): Promise<boolean> => {
    try {
      await noteService.leaveSharedNote(noteId);
      ++requestVersion.current;
      setIsLoading(false);
      setSharedNotes(rows => rows.filter(n => n.id !== noteId));
      toast.success('Ya no recibes esta nota');
      return true;
    } catch (error) {
      toast.error(getRequestErrorMessage(error, 'No se pudo abandonar la nota.'));
      return false;
    }
  };
  const saveSharedNote = async (id: string, fields: DraftFields, version?: number) => {
    const epoch = draftStore.epoch();
    const { note } = (await noteService.updateSharedNote(id, {
      ...fields,
      ...(version === undefined ? {} : { version }),
    })) as { note: SharedNote };
    if (epoch === draftStore.epoch())
      setSharedNotes(previous =>
        previous.map(other => (other.id === id ? { ...other, ...note } : other))
      );
    return note;
  };

  const handleTabChange = useCallback(
    (tabId: string, loadNotes: () => void) => {
      setActiveTab(tabId);
      if (tabId === 'my-notes') {
        loadNotes();
      } else if (tabId === 'shared-notes') {
        loadSharedNotes();
      }
    },
    [loadSharedNotes]
  );

  const handleExportSharedNote = (format: string, noteData: string | SharedNote) => {
    // Si recibimos un string (ID), buscar la nota en el estado
    if (typeof noteData === 'string') {
      const noteId = noteData;
      const note = sharedNotes.find(n => n.id === noteId);
      if (!note) return;

      exportByFormat(format, note);
    }
    // Si recibimos un objeto nota completo, usarlo directamente
    else {
      exportByFormat(format, noteData);
    }
  };

  // Actualizar esta función también
  const exportByFormat = (format: string, note: SharedNote) => {
    // Asegurar que content sea un string
    const content = note.content || '';

    switch (format) {
      case 'pdf':
        void exportAsPDFHelper(note.title, content, { images: note.images });
        break;
      case 'txt':
        exportAsTXT(noteTitle(note), content);
        break;
      default:
        break;
    }
  };

  const exportAsTXT = (title: string, content: string) => {
    const element = document.createElement('a');
    const file = new Blob([content], { type: 'text/plain' });
    element.href = URL.createObjectURL(file);
    element.download = `${title}.txt`;
    document.body.appendChild(element);
    element.click();
    URL.revokeObjectURL(element.href);
    document.body.removeChild(element);
  };

  // Verificar notas compartidas al inicio
  useEffect(() => {
    void checkSharedNotes();
    return () => {
      requestVersion.current += 1;
      inFlight.current = false;
    };
  }, [checkSharedNotes]);

  return {
    activeTab,
    hasSharedNotes,
    sharedNotes,
    isLoading,
    loadError,
    setActiveTab,
    loadSharedNotes,
    checkSharedNotes,
    handleTabChange,
    saveSharedNote,
    handleLeaveSharedNote,
    handleExportSharedNote,
  };
}
