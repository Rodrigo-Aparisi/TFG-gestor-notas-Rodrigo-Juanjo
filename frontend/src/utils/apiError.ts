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
