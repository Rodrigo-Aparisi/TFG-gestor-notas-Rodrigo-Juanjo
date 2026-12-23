import { useState } from 'react';

/**
 * Con una nota abierta, la lista de detrás no se reordena mientras se escribe: se coloca al cerrar.
 * Las borradas desaparecen al momento. Las nuevas salen las primeras o, con `hideNew` (la nota
 * abierta es una ventana encima de la lista), esperan también a que se cierre.
 */
export function useHeldOrder<T extends { id: string }>(
  sorted: T[],
  all: T[],
  holding: boolean,
  view: string,
  hideNew = false
): T[] {
  const [held, setHeld] = useState<{ ids: string[]; known: string[]; view: string } | null>(null);
  if (!holding) {
    if (held) setHeld(null);
    return sorted;
  }
  if (held?.view !== view) {
    setHeld({ ids: sorted.map(row => row.id), known: all.map(row => row.id), view });
    return sorted;
  }
  const rows = new Map(all.map(row => [row.id, row]));
  return [
    ...(hideNew ? [] : all.filter(row => !held.known.includes(row.id))),
    ...held.ids.flatMap(id => rows.get(id) ?? []),
  ];
}
