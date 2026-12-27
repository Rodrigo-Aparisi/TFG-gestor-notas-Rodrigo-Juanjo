import type { NoteBirth } from '../../types';
import type { Text } from './db';

/**
 * Lo que se está guardando ahora mismo. Al cerrar la app de golpe, el navegador puede cortar la
 * escritura en la base de datos a medias, y `localStorage` es lo único que da tiempo a escribir.
 * Se apunta antes de guardar y al ocultarse la app, se borra al terminar, y al abrir la copia se
 * guarda lo que quedara.
 */
export interface LastWords {
  id: string;
  fields: Partial<Text>;
  base: Text & { version: number };
  folder?: string;
  born?: NoteBirth;
  inbox?: boolean;
}

const prefixOf = (account: string) => `olympus.phone-last.${account}.`;

const keysOf = (account: string): string[] => {
  try {
    return Object.keys(localStorage).filter(key => key.startsWith(prefixOf(account)));
  } catch {
    return [];
  }
};

/** Lo que se apuntó al ocultarse la app. Ningún guardado lo va a borrar si se descarta. */
const unclaimed = new Set<string>();

/**
 * Si no cabe, no pasa nada: el guardado en la base de datos sigue su curso. `hiding`: se apunta al
 * ocultarse la app, sin que haya empezado a guardarse.
 */
export function noteDown(account: string, words: LastWords, hiding = false) {
  const key = prefixOf(account) + words.id;
  if (hiding) unclaimed.add(key);
  else unclaimed.delete(key);
  try {
    localStorage.setItem(key, JSON.stringify(words));
  } catch {
    // Sin sitio o sin localStorage.
  }
}

/** La nota ya está guardada con `text`: lo apuntado sobra, salvo que fuera algo más nuevo. */
export function wordsSaved(account: string, id: string, text: Text) {
  try {
    const key = prefixOf(account) + id;
    const value = localStorage.getItem(key);
    if (!value) return;
    const { title = text.title, content = text.content } = (JSON.parse(value) as LastWords).fields;
    if (title === text.title && content === text.content) localStorage.removeItem(key);
  } catch {
    // Sin localStorage no había nada apuntado.
  }
}

/** Lo apuntado al ocultarse la app que ya no está entre lo escrito (`ids`): se descartó. */
export function dropDiscarded(account: string, ids: string[]) {
  const prefix = prefixOf(account);
  for (const key of unclaimed) {
    if (!key.startsWith(prefix) || ids.includes(key.slice(prefix.length))) continue;
    unclaimed.delete(key);
    try {
      localStorage.removeItem(key);
    } catch {
      // Sin localStorage no había nada apuntado.
    }
  }
}

export function leftBehind(account: string): LastWords[] {
  return keysOf(account).flatMap(key => {
    const value = localStorage.getItem(key);
    try {
      return value ? [JSON.parse(value) as LastWords] : [];
    } catch {
      return [];
    }
  });
}

export function forgetWords(account: string) {
  keysOf(account).forEach(key => localStorage.removeItem(key));
}
