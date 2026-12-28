/** Un fallo al entrar en la cuenta, con el texto que se enseña. */
export class EntryError extends Error {
  constructor(
    message: string,
    readonly code?: string,
    /** La contraseña valía y falta el segundo paso: lo que lo deja terminar. */
    readonly ticket?: string
  ) {
    super(message);
    this.name = 'EntryError';
  }
}
