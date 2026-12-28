import {
  getErrorCode,
  getErrorStatus,
  getFieldErrors,
  getFriendlyErrorMessage,
} from './errorMessages';

export interface ApiError {
  message: string;
  code?: string;
  status?: number;
  errors?: Array<{ field?: string; message?: string }>;
}

/**
 * Converts an unknown catch error (typically from axios) to a typed ApiError.
 */
export function toApiError(err: unknown): ApiError {
  return {
    message: getFriendlyErrorMessage(err, 'Error desconocido'),
    code: getErrorCode(err),
    status: getErrorStatus(err),
    errors: getFieldErrors(err),
  };
}

export class NoteConflictError extends Error {
  readonly response: {
    status: number;
    data: {
      error: { code: string; message: string };
      note: import('../services/draftStore').DraftNote;
    };
  };
  constructor(
    public note: import('../services/draftStore').DraftNote,
    message: string
  ) {
    super(message);
    this.name = 'NoteConflictError';
    this.response = { status: 409, data: { error: { code: 'NOTE_CONFLICT', message }, note } };
  }
}

export function noteSaveError(error: unknown): Error {
  const message = getFriendlyErrorMessage(error, 'No se ha guardado');
  const response = (
    error as {
      response?: { status?: number; data?: { note?: import('../services/draftStore').DraftNote } };
    }
  )?.response;
  if (getErrorCode(error) === 'NOTE_CONFLICT' && response?.data?.note)
    return new NoteConflictError(response.data.note, message);
  // El código dice por qué no hubo respuesta: la conexión o el llavero del iPhone.
  const { code } = (error ?? {}) as { code?: unknown };
  return Object.assign(new Error(message), { response, code });
}
