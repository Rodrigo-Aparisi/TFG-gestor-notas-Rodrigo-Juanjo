/**
 * Mapeo de errores del backend a mensajes amigables para la UI.
 *
 * El backend responde con DOS formas según la ruta:
 *   1. errorHandler centralizado:  { success:false, error: { message, code, errors? } }
 *   2. middlewares/controladores:  { error: 'mensaje', details?, errors?: [{field,message}] }
 *
 * `getFriendlyErrorMessage` normaliza ambas, prioriza un mensaje por `code`
 * (consistente y localizado), y degrada con elegancia al mensaje del backend
 * o a un fallback genérico. Nunca devuelve "[object Object]".
 */

import axios from 'axios';

type FieldError = { field?: string; message?: string };

interface BackendErrorData {
  error?: string | { message?: string; code?: string; errors?: FieldError[] };
  message?: string;
  code?: string;
  errors?: FieldError[];
}

/** Mensajes amigables por código de error conocido del backend. */
export const CODE_MESSAGES: Record<string, string> = {
  MISSING_FIELDS: 'Faltan campos obligatorios.',
  REMINDER_NOT_CURRENT:
    'La serie ya ha pasado a la siguiente vez. Para cambiar la repetición, abre la siguiente.',
  REMINDER_CHANGED: 'No se ha deshecho: la fecha se ha vuelto a cambiar después.',
  REMINDER_IN_PAST: 'Esa fecha ya ha pasado. Elige otra.',
  REMINDER_TEXT:
    'El recordatorio necesita un título, y ni el título ni la descripción pueden ser tan largos.',
  PROPOSAL_NOT_FOUND:
    'Esta propuesta ya no está: ha caducado, la han retirado o quien la hizo ya no tiene acceso.',
  PROPOSAL_DECIDED: 'Esta propuesta ya se había decidido en otro sitio.',
  PROPOSAL_FOLDER_CHANGED:
    'La carpeta que veías ya no está. No se ha guardado nada: si sigues, la nota entra sin carpeta.',
  PROPOSAL_NOT_UNDOABLE: 'Ya no se puede deshacer: ha cambiado después.',
  PROPOSAL_OUT_OF_REACH:
    'Quien lo propuso ya no llega a esa nota o carpeta, así que no se puede aceptar.',
  NOTE_IN_TRASH: 'Esa nota está en la papelera. Recupérala antes de seguir.',
  VERSION_REQUIRED: 'Falta saber qué texto tenías delante. Vuelve a abrir la propuesta.',
  NOTE_EMPTY: 'La nota no puede quedar vacía.',
  FOLDER_NAME_TAKEN: 'Ya tienes una carpeta con ese nombre.',
  FOLDER_NOT_FOUND: 'Esa carpeta ya no está. Elige otra.',
  DIARY_FOLDER: 'La carpeta Diario es solo para las notas del día.',
  TEMPLATE_CHANGED: 'Esta plantilla se ha cambiado en otro sitio.',
  TEMPLATE_GONE: 'Esta plantilla se ha quitado en otro sitio.',
  DIARY_TEMPLATE: 'La nota del día siempre tiene una plantilla. Puedes dejarla en blanco.',
  TOO_MANY_TEMPLATES: 'Ya tienes 100 plantillas. Quita alguna para añadir otra.',
  TASK_CHANGED: 'La nota ha cambiado y esa tarea ya no está igual.',
  IMPORT_UNDONE:
    'Esta importación se ha deshecho en otro sitio. Elige otra vez el archivo para empezar otra.',
  PASSWORD_UNCHANGED: 'La contraseña nueva debe ser distinta de la actual.',
  USER_EXISTS: 'Ese usuario o correo ya está registrado.',
  USER_NOT_FOUND: 'No existe una cuenta con ese correo.',
  INVALID_PASSWORD: 'Contraseña incorrecta.',
  INVALID_TOKEN: 'Tu sesión no es válida. Inicia sesión de nuevo.',
  TOKEN_EXPIRED: 'Tu sesión ha expirado. Inicia sesión de nuevo.',
  MISSING_REFRESH_TOKEN: 'Tu sesión ha expirado. Inicia sesión de nuevo.',
  INVALID_REFRESH_TOKEN: 'Tu sesión ha expirado. Inicia sesión de nuevo.',
  EXPIRED_REFRESH_TOKEN: 'Tu sesión ha expirado. Inicia sesión de nuevo.',
  CSRF_HEADER_MISSING: 'Petición no válida. Recarga la página e inténtalo de nuevo.',
  VALIDATION_ERROR: 'Hay datos inválidos en el formulario. Revísalos e inténtalo de nuevo.',
  PAYLOAD_TOO_LARGE: 'El contenido es demasiado grande. Reduce su tamaño e inténtalo de nuevo.',
  INVALID_JSON: 'La petición no es válida. Recarga la página e inténtalo de nuevo.',
  ORIGIN_DENIED: 'No se permite esta petición. Abre la aplicación e inténtalo de nuevo.',
};

export const NO_CONNECTION = 'No hay conexión. Comprueba tu internet e inténtalo de nuevo.';
/** Una propuesta, una plantilla o una nota compartida a medias solo están en memoria: cerrar las pierde. */
export const REOPEN_APP =
  'Si sigue así, copia lo que tengas sin guardar, cierra la app y vuelve a abrirla.';
export const SESSION_LOCKED = `Este iPhone no deja usar ahora tu sesión guardada. ${REOPEN_APP}`;
/** Al entrar todavía no hay sesión guardada ni nada escrito que copiar: se dice solo lo que pasa. */
export const SIGN_IN_LOCKED =
  'Este iPhone no deja guardar ahora tu sesión. Cierra la app, vuelve a abrirla y prueba otra vez.';
/** Al entrar con contraseña: «credenciales» no le dice a nadie qué ha escrito mal. */
export const WRONG_SIGN_IN = 'El correo o la contraseña no coinciden.';
/** Una foto que ahora no se puede traer, según lo que falle. */
export const photoLater = (locked: boolean) =>
  `La foto se verá ${locked ? 'cuando el iPhone deje usar tu sesión' : 'con conexión'}`;
const SLOW_SERVER = 'El servidor tarda demasiado en responder. Inténtalo de nuevo.';
const DEFAULT_FALLBACK = 'Ha ocurrido un error. Inténtalo de nuevo.';

function errorData(error: unknown): BackendErrorData | undefined {
  const data = (error as { response?: { data?: unknown } })?.response?.data;
  return data && typeof data === 'object' ? (data as BackendErrorData) : undefined;
}

export function getErrorCode(error: unknown): string | undefined {
  const data = errorData(error);
  if (data?.error && typeof data.error === 'object' && typeof data.error.code === 'string') {
    return data.error.code;
  }
  return typeof data?.code === 'string' ? data.code : undefined;
}

export function getErrorStatus(error: unknown): number | undefined {
  return (error as { response?: { status?: number } })?.response?.status;
}

export function getFieldErrors(error: unknown): FieldError[] | undefined {
  const data = errorData(error);
  const fields =
    data?.error && typeof data.error === 'object'
      ? (data.error.errors ?? data.errors)
      : data?.errors;
  return Array.isArray(fields) ? fields.filter(e => e && typeof e.message === 'string') : undefined;
}

/** Error de un formulario que sabe qué texto va junto a cada campo. */
export class FieldsError extends Error {
  constructor(
    message: string,
    readonly fields: Record<string, string>
  ) {
    super(message);
    this.name = 'FieldsError';
  }
}

/** Une razones en frases, sin repetirlas. */
const asSentences = (reasons: string[]) =>
  [...new Set(reasons)].map(reason => `${reason.replace(/\.$/, '')}.`).join(' ');

/** Une las razones de cada campo en frases, sin repetirlas. */
function fieldReasons(error: unknown): string {
  return asSentences(
    (getFieldErrors(error) ?? []).map(e => e.message?.trim() ?? '').filter(Boolean)
  );
}

/** Las razones del servidor, agrupadas por el campo al que pertenecen. */
export function getReasonsByField(error: unknown): Record<string, string> {
  const byField = new Map<string, string[]>();
  for (const { field, message } of getFieldErrors(error) ?? []) {
    const reason = message?.trim();
    if (field && reason) byField.set(field, [...(byField.get(field) ?? []), reason]);
  }
  return Object.fromEntries(
    [...byField].map(([field, reasons]) => [
      field,
      new Set(reasons).size === 1 ? reasons[0] : asSentences(reasons),
    ])
  );
}

/**
 * Devuelve un mensaje de error legible a partir de un error de axios (o cualquier
 * error), mapeando códigos conocidos del backend a textos amigables.
 */
export function getFriendlyErrorMessage(
  error: unknown,
  fallback: string = DEFAULT_FALLBACK
): string {
  const data = errorData(error);
  if (getErrorStatus(error) === 413) return CODE_MESSAGES.PAYLOAD_TOO_LARGE;

  if (data && typeof data === 'object') {
    // Con datos inválidos, lo útil son las razones de cada campo, no el texto general.
    const code = getErrorCode(error);
    const reasons = !code || code === 'VALIDATION_ERROR' ? fieldReasons(error) : '';
    if (reasons) return reasons;
    // «Error interno del servidor» no ayuda: mejor lo que no se ha podido hacer.
    if (code === 'INTERNAL_ERROR') return fallback;
    if (code && Object.prototype.hasOwnProperty.call(CODE_MESSAGES, code)) {
      return CODE_MESSAGES[code];
    }

    if (typeof data.error === 'string') return data.error;
    if (data.error && typeof data.error === 'object' && typeof data.error.message === 'string') {
      return data.error.message;
    }
    if (typeof data.message === 'string') return data.message;
  }

  if (axios.isAxiosError(error) && !error.response) {
    if (error.code === 'ERR_NETWORK') return NO_CONNECTION;
    if (error.code === 'KEYCHAIN') return SESSION_LOCKED;
    if (error.code === 'ECONNABORTED' || error.code === 'ETIMEDOUT') return SLOW_SERVER;
  }

  if (!axios.isAxiosError(error) && error instanceof Error && error.message) return error.message;

  return fallback;
}

/**
 * Como `getFriendlyErrorMessage`, pero solo confía en lo que viene de una petición:
 * el texto de un `Error` interno no se enseña nunca.
 */
export function getRequestErrorMessage(error: unknown, fallback: string): string {
  const fromRequest = axios.isAxiosError(error) || getErrorStatus(error) !== undefined;
  return fromRequest ? getFriendlyErrorMessage(error, fallback) : fallback;
}

/** Por qué una petición se ha quedado sin respuesta: casi siempre la red; en el iPhone, también el llavero. */
export const noAnswerMessage = (error: unknown): string =>
  axios.isAxiosError(error) && error.code === 'KEYCHAIN' ? SESSION_LOCKED : NO_CONNECTION;
