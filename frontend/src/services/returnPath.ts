/** Páginas sin sesión: no hay que volver a ellas (y la de la contraseña puede llevar un secreto). */
const PUBLIC = /^\/(?:$|[?#/]|login|forgot-password|reset-password)/;

let saved: { path: string; account?: string } | null = null;

/**
 * La página a la que volver después de iniciar sesión, cuando se llegó al login sin quererlo. Solo
 * en memoria, y solo para la misma cuenta si se sabe cuál era.
 */
export const returnPath = {
  save(path: string, account?: string) {
    if (path.startsWith('/') && !PUBLIC.test(path)) saved = { path, account };
  },
  /** Alguien con cuenta conocida ha llegado al login sin pedirlo: su sesión se cerró sola. */
  lostSession(): boolean {
    return Boolean(saved?.account);
  },
  take(account: string): string {
    const found = saved;
    saved = null;
    return found && (!found.account || found.account === account) ? found.path : '/notes';
  },
};
