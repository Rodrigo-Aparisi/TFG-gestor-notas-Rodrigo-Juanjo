import { ChangeObject, diffLines, diffWordsWithSpace } from 'diff';

// Comparar dos textos largos y muy distintos puede tardar segundos y dejar la página parada.
const LIMIT = { timeout: 300 };

/** Qué cambió de un texto a otro: por palabras o, si son muchas, por líneas. Nada si ni así. */
export const textDiff = (before: string, after: string): ChangeObject<string>[] | undefined =>
  diffWordsWithSpace(before, after, LIMIT) ?? diffLines(before, after, LIMIT);
