import { useEffect, useMemo, useRef } from 'react';
import toast from 'react-hot-toast';
import { isNewNoteId } from '../services/draftStore';
import { OpenNote } from './useOpenNote';

interface Options<T> {
  openNote: OpenNote;
  /** El id del servidor de una nota recién creada. */
  idOf: (id: string) => string;
  notes: T[];
  blank: (id: string) => T;
  /** Todas las listas donde podría estar han llegado. */
  ready: boolean;
  /** Está abierta, pero es de otra lista. */
  elsewhere?: (id: string) => boolean;
}

/** La nota que dice la dirección. Si ya no existe, el editor se cierra. */
export function useOpenedNote<T extends { id: string }>({
  openNote,
  idOf,
  notes,
  blank,
  ready,
  elsewhere,
}: Options<T>): T | undefined {
  const { id, close, rename } = openNote;
  const real = id && idOf(id);
  const fresh = useMemo(
    () => (id && isNewNoteId(id) ? blank(id) : undefined),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- una nota en blanco por id
    [id]
  );
  const listed = notes.find(row => row.id === real);
  // Al crearse, su id del servidor se sabe un instante antes de que la lista la traiga.
  const note = listed ?? fresh;

  const created = !!listed && id !== real;
  useEffect(() => {
    if (created && id && real) rename(id, real);
  }, [created, id, real, rename]);

  const seen = useRef<string | null>(null);
  const present = !!note || (!!real && !!elsewhere?.(real));
  useEffect(() => {
    if (!real) {
      seen.current = null;
      return;
    }
    if (present) {
      seen.current = real;
      return;
    }
    if (!ready) return;
    // Si estaba abierta, la acaba de quitar quien la mira; si no, el enlace es viejo.
    if (seen.current !== real) toast.error('Esta nota ya no está disponible');
    close();
  }, [real, present, ready, close]);

  return note;
}
