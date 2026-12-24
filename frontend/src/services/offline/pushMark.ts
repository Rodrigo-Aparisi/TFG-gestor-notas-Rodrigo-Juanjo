/**
 * En este navegador, qué cuenta tiene los avisos activados y con qué aparato. Es lo que se sabe
 * al arrancar, antes de preguntar al servidor.
 */
export interface PushMark {
  user: string;
  device: string;
  /** La sesión terminó sola: al volver a entrar, el aparato se registra con la sesión nueva. */
  ended?: boolean;
}
const KEY = 'olympus.push';

export const pushMark = {
  get(): PushMark | null {
    try {
      const mark = JSON.parse(localStorage.getItem(KEY) ?? 'null') as PushMark | null;
      return mark?.user && mark.device ? mark : null;
    } catch {
      return null;
    }
  },
  set: (mark: PushMark) => localStorage.setItem(KEY, JSON.stringify(mark)),
  clear: () => localStorage.removeItem(KEY),
};
