import { AxiosError } from 'axios';
import { getErrorCode, getFriendlyErrorMessage } from '../errorMessages';
import { toApiError } from '../apiError';
import { getErrorMessage } from '../../types';
import { attachmentMessage } from '../../services/attachments';
import { isRefreshConflict } from '../../services/refreshConflict';
import api, { noteService, accountService as legacyAccountService } from '../../services/api';
import { accountService } from '../../services/accountService';

const failure = (data: unknown, status = 409) =>
  Object.assign(new AxiosError('Request failed with status code ' + status), {
    response: { data, status },
  });

it.each([
  { error: 'Mensaje legible', code: 'CUSTOM' },
  { error: { message: 'Mensaje legible', code: 'CUSTOM' } },
])('comparte mensaje y código en todos los lectores: %j', data => {
  const error = failure(data);
  expect(getErrorCode(error)).toBe('CUSTOM');
  expect(getFriendlyErrorMessage(error)).toBe('Mensaje legible');
  expect(getErrorMessage(error)).toBe('Mensaje legible');
  expect(toApiError(error)).toMatchObject({
    message: 'Mensaje legible',
    code: 'CUSTOM',
    status: 409,
  });
});

it('traduce el 413 HTML de nginx', () => {
  expect(getFriendlyErrorMessage(failure('<html>413 Request Entity Too Large</html>', 413))).toBe(
    'El contenido es demasiado grande. Reduce su tamaño e inténtalo de nuevo.'
  );
});

it.each([new AxiosError('Network Error'), failure({}, 503), failure({ error: {} })])(
  'no muestra mensajes de axios ni objetos',
  error => {
    expect(getFriendlyErrorMessage(error, 'No se pudo guardar')).toBe('No se pudo guardar');
  }
);

it.each(['antiguo', 'nuevo'])('adjuntos y renovación leen el formato %s', format => {
  const data = (code: string) =>
    format === 'nuevo' ? { error: { code } } : { code, error: 'Fallo' };
  expect(attachmentMessage(failure(data('ATTACHMENT_QUOTA')))).toBe(
    'Cuota de almacenamiento agotada'
  );
  expect(isRefreshConflict(failure(data('REFRESH_CONFLICT')))).toBe(true);
});

it.each(['propia', 'compartida', 'cuenta', 'cuenta antigua'])(
  '%s conserva el mensaje estructurado',
  async target => {
    const error = failure({ error: { message: 'Mensaje del servidor', code: 'CUSTOM' } });
    const spy = vi.spyOn(api, 'put').mockRejectedValue(error);
    try {
      const request =
        target === 'propia'
          ? noteService.updateNote('n', { title: 'Título' })
          : target === 'compartida'
            ? noteService.updateSharedNote('n', { title: 'Título' })
            : (target === 'cuenta' ? accountService : legacyAccountService).updateUser({
                username: 'uno',
                email: 'uno@example.test',
                currentPassword: 'sintética',
              });
      await expect(request).rejects.toThrow('Mensaje del servidor');
    } finally {
      spy.mockRestore();
    }
  }
);

it.each([
  [
    'la contraseña equivocada',
    failure({ error: { code: 'INVALID_CREDENTIALS' } }, 401),
    { currentPassword: 'Contraseña actual incorrecta' },
  ],
  [
    'los datos que no valen',
    failure(
      {
        error: {
          code: 'VALIDATION_ERROR',
          errors: [
            { field: 'email', message: 'Email no válido' },
            { field: 'newPassword', message: 'Falta un número' },
            { field: 'newPassword', message: 'Falta una mayúscula' },
          ],
        },
      },
      400
    ),
    { email: 'Email no válido', newPassword: 'Falta un número. Falta una mayúscula.' },
  ],
])('al guardar la cuenta dice qué campo tiene %s', async (_, error, fields) => {
  const spy = vi.spyOn(api, 'put').mockRejectedValue(error);
  try {
    await expect(
      accountService.updateUser({ currentPassword: 'x' } as Parameters<
        typeof accountService.updateUser
      >[0])
    ).rejects.toMatchObject({ fields });
  } finally {
    spy.mockRestore();
  }
});
