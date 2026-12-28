/** Para buscar sin que importen mayúsculas ni acentos. */
export const plain = (text: string): string =>
  text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();

/** Si un texto tiene todas las palabras buscadas, en cualquier orden. Sin nada que buscar, siempre. */
export function matcher(search: string): (written: string) => boolean {
  const query = search.trim();
  // Solo signos, como "[ ]": se buscan tal cual.
  if (!/[\p{L}\p{N}]/u.test(query)) return written => written.includes(query);
  const words = plain(query).split(/\s+/);
  return written => {
    const text = plain(written);
    return words.every(word => text.includes(word));
  };
}
