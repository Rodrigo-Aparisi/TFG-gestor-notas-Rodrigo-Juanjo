import { expect, it, jest } from '@jest/globals';
import api from '../api';
import { accountService } from '../accountService';
import { clientLogger } from '../../utils/clientLogger';
it('no imprime configuración, respuesta ni contraseña de Axios', async () => {
  const marker = 'CREDENCIAL_SINTETICA_B';
  const spy = jest.spyOn(console, 'error').mockImplementation(() => {});
  const post = jest.spyOn(api, 'put').mockRejectedValue({
    isAxiosError: true,
    message: marker,
    config: { data: marker, headers: { Authorization: marker } },
    response: { status: 500, data: { error: 'Error interno' } },
  });
  try {
    await expect(
      accountService.updateUser({
        username: 'test',
        email: 'test@example.test',
        currentPassword: marker,
      })
    ).rejects.toThrow();
    expect(JSON.stringify(spy.mock.calls)).not.toContain(marker);
  } finally {
    post.mockRestore();
    spy.mockRestore();
  }
});
it('clientLogger conserva la categoría y el mensaje de operación', () => {
  const spy = jest.spyOn(console, 'error').mockImplementation(() => {});
  try {
    clientLogger.error('Error loading notes');
    expect(spy).toHaveBeenCalledWith('[ERROR] Error loading notes');
  } finally {
    spy.mockRestore();
  }
});
