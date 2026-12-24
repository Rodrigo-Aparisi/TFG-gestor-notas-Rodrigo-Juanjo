import { useState } from 'react';
import toast from 'react-hot-toast';
import { deviceName, push } from '../services/push';
import { isSessionClosedError } from '../services/tokenStore';
import { getErrorCode, getFriendlyErrorMessage } from '../utils/errorMessages';

/** "este teléfono" en el móvil y "este ordenador" en lo demás. */
export const thisDevice = () =>
  /^(iPhone|iPad|Android)/.test(deviceName()) ? 'este teléfono' : 'este ordenador';

export async function sendTest() {
  try {
    await push.test();
    toast.success('Enviado. Tiene que sonar enseguida', { id: 'push' });
  } catch (error) {
    if (isSessionClosedError(error)) return;
    toast.error(
      getErrorCode(error) === 'PUSH_GONE'
        ? 'Los avisos se habían apagado aquí. Actívalos otra vez'
        : getFriendlyErrorMessage(error, 'No se ha podido enviar la prueba'),
      { id: 'push' }
    );
  }
}

/** Activar los avisos aquí, contando cómo ha ido. */
export function useEnablePush() {
  const [busy, setBusy] = useState(false);
  const enable = async () => {
    const wasBlocked = push.state().status === 'blocked';
    setBusy(true);
    try {
      const result = await push.enable();
      if (result === 'on')
        toast.success(
          <span className="undo-toast">
            Listo. {thisDevice().replace('e', 'E')} ya te avisa
            <button
              type="button"
              onClick={() => {
                toast.dismiss('push');
                void sendTest();
              }}
            >
              Probar
            </button>
          </span>,
          { id: 'push', duration: 8000, style: { maxWidth: 'min(26rem, calc(100vw - 1rem))' } }
        );
      else if (result === 'blocked' && wasBlocked)
        toast.error('Los avisos siguen bloqueados', { id: 'push' });
      return result;
    } catch (error) {
      if (!isSessionClosedError(error))
        toast.error(getFriendlyErrorMessage(error, 'No se han podido activar los avisos'), {
          id: 'push',
        });
      return 'failed';
    } finally {
      setBusy(false);
    }
  };
  return { busy, enable };
}
