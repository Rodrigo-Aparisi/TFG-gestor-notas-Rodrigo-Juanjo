import { useEffect, useState } from 'react';
import { usePhone } from '../../hooks/usePhone';
import type { Pending } from '../../services/offline/db';

/** Subir suele tardar un instante: solo se cuenta si pasa de aquí. */
const SLOW_MS = 1000;

/** Título de los avisos cuando lo que falla es el llavero del iPhone y no la conexión. */
export const LOCKED = 'El iPhone no deja usar tu sesión';

/** Cambió en dos sitios y hay que elegir. Lo que se tira no pregunta nada. */
export const isClash = (entry: Pending | undefined): boolean => !!entry?.other && !entry.trash;

/** `active`, pero solo cuando lleva un rato siéndolo. */
export function useSlow(active: boolean): boolean {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!active) return;
    const timer = setTimeout(() => setSlow(true), SLOW_MS);
    return () => {
      clearTimeout(timer);
      setSlow(false);
    };
  }, [active]);
  return active && slow;
}

export type Upload = 'waiting' | 'uploading' | 'clash' | 'rejected';

/** Cómo va la subida de una nota propia. Nada si está al día o sube sin que se note. */
export function useUpload(id: string | undefined): Upload | undefined {
  const { store, progress } = usePhone();
  const entry = id === undefined ? undefined : store?.entry(id);
  const online = !!progress?.reachable;
  const slow = useSlow(!!entry && online);
  if (!entry) return undefined;
  if (isClash(entry)) return 'clash';
  if (entry.error) return 'rejected';
  if (!online) return 'waiting';
  if (!slow) return undefined;
  return progress?.uploading === entry.id ? 'uploading' : 'waiting';
}

export const changes = (count: number) => (count === 1 ? '1 cambio' : `${count} cambios`);

const clock = (time: number) =>
  new Date(time).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });

/** "a las 9:05", con el día si no es hoy. */
export function moment(time: number): string {
  const date = new Date(time);
  if (date.toDateString() === new Date().toDateString()) return `a las ${clock(time)}`;
  const day = date.toLocaleDateString('es-ES', { day: 'numeric', month: 'long' });
  return `el ${day} a las ${clock(time)}`;
}

/** Lo mismo, para una etiqueta: "9:05" o "23 dic, 9:05". */
export function shortMoment(time: number): string {
  const date = new Date(time);
  if (date.toDateString() === new Date().toDateString()) return clock(time);
  return `${date.toLocaleDateString('es-ES', { day: 'numeric', month: 'short' })}, ${clock(time)}`;
}
