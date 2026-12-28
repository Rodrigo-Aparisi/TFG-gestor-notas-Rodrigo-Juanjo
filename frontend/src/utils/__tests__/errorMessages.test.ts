import { AxiosError } from 'axios';
import { getFriendlyErrorMessage } from '../errorMessages';

const axiosErr = (data: unknown) => ({ response: { data } });

describe('getFriendlyErrorMessage', () => {
  it('mapea un code conocido a su mensaje amigable (forma errorHandler)', () => {
    const e = axiosErr({
      success: false,
      error: { message: 'Contraseña incorrecta', code: 'INVALID_PASSWORD' },
    });
    expect(getFriendlyErrorMessage(e)).toBe('Contraseña incorrecta.');
  });

  it('nunca devuelve [object Object] con la forma-objeto sin code conocido', () => {
    const e = axiosErr({
      success: false,
      error: { message: 'Algo concreto', code: 'WEIRD_CODE' },
    });
    expect(getFriendlyErrorMessage(e)).toBe('Algo concreto');
  });

  it('usa el string cuando error es un string (forma middleware)', () => {
    const e = axiosErr({ error: 'Acceso denegado' });
    expect(getFriendlyErrorMessage(e)).toBe('Acceso denegado');
  });

  it('une los mensajes de errores de validación por campo', () => {
    const e = axiosErr({
      error: 'Validación fallida',
      errors: [
        { field: 'email', message: 'Email inválido.' },
        { field: 'password', message: 'Muy corta.' },
      ],
    });
    expect(getFriendlyErrorMessage(e)).toBe('Email inválido. Muy corta.');
  });

  it('mapea CSRF_HEADER_MISSING', () => {
    const e = axiosErr({ error: 'CSRF...', code: 'CSRF_HEADER_MISSING' });
    expect(getFriendlyErrorMessage(e)).toBe(
      'Petición no válida. Recarga la página e inténtalo de nuevo.'
    );
  });

  it('cae al mensaje de un Error normal', () => {
    expect(getFriendlyErrorMessage(new Error('boom'))).toBe('boom');
  });

  it('usa el fallback por defecto cuando no hay nada útil', () => {
    expect(getFriendlyErrorMessage({})).toBe('Ha ocurrido un error. Inténtalo de nuevo.');
  });

  it('respeta un fallback personalizado', () => {
    expect(getFriendlyErrorMessage({}, 'Error al guardar')).toBe('Error al guardar');
  });

  // Forma real de backend/src/middleware/validate.ts
  const invalid = (errors: { field: string; message: string }[]) =>
    axiosErr({
      error: { message: 'Validación fallida', code: 'VALIDATION_ERROR' },
      details: errors.map(e => `${e.field}: ${e.message}`).join('\n'),
      errors,
    });

  it('con datos inválidos dice la razón de cada campo, una frase por motivo y sin repetir', () => {
    const e = invalid([
      {
        field: 'newPassword',
        message: 'La contraseña debe tener al menos 8 caracteres',
      },
      {
        field: 'newPassword',
        message: 'La contraseña debe incluir al menos un número',
      },
      {
        field: 'newPassword',
        message: 'La contraseña debe incluir al menos un número',
      },
    ]);
    expect(getFriendlyErrorMessage(e)).toBe(
      'La contraseña debe tener al menos 8 caracteres. La contraseña debe incluir al menos un número.'
    );
  });

  it('con datos inválidos sin razones conserva el texto general', () => {
    expect(getFriendlyErrorMessage(invalid([]))).toBe(
      'Hay datos inválidos en el formulario. Revísalos e inténtalo de nuevo.'
    );
  });

  it('sin respuesta del servidor dice que no hay conexión', () => {
    const e = new AxiosError('Network Error', AxiosError.ERR_NETWORK);
    expect(getFriendlyErrorMessage(e, 'Error al guardar')).toBe(
      'No hay conexión. Comprueba tu internet e inténtalo de nuevo.'
    );
  });

  it('si el iPhone no deja usar la sesión guardada lo dice, y no habla de internet', () => {
    const e = new AxiosError('La parte nativa no ha podido con la sesión', 'KEYCHAIN');
    expect(getFriendlyErrorMessage(e, 'Error al guardar')).toBe(
      'Este iPhone no deja usar ahora tu sesión guardada. Si sigue así, copia lo que tengas sin guardar, cierra la app y vuelve a abrirla.'
    );
  });

  it('si el servidor no contesta a tiempo lo dice', () => {
    const e = new AxiosError('timeout of 1000ms exceeded', AxiosError.ECONNABORTED);
    expect(getFriendlyErrorMessage(e, 'Error al guardar')).toBe(
      'El servidor tarda demasiado en responder. Inténtalo de nuevo.'
    );
  });

  it('un fallo interno dice qué no se pudo hacer, no "Error interno del servidor"', () => {
    const error = {
      response: {
        status: 500,
        data: { error: { message: 'Error interno del servidor', code: 'INTERNAL_ERROR' } },
      },
    };
    expect(getFriendlyErrorMessage(error, 'No se pudo fijar la nota')).toBe(
      'No se pudo fijar la nota'
    );
  });
});
