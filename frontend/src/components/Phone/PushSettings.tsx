import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { useAuth } from '../../contexts/AuthContext';
import { sendTest, thisDevice, useEnablePush } from '../../hooks/useEnablePush';
import { useNow } from '../../hooks/useNow';
import { usePush } from '../../hooks/usePush';
import { push } from '../../services/push';
import { isSessionClosedError } from '../../services/tokenStore';
import type { PushSettings as Settings } from '../../types';
import { getFriendlyErrorMessage } from '../../utils/errorMessages';
import { dayName, dayOf } from '../Reminders/reminderDates';
import { PushBlocked } from './PushOffer';
import { Switch } from './Switch';

const KINDS: [keyof Settings, string, string][] = [
  ['reminders', 'Recordatorios', 'A la hora que pusiste en cada uno'],
  ['digest', 'Resumen de la mañana', 'A las 9:00, solo si hay algo para hoy'],
  ['sharedNew', 'Notas nuevas en tus grupos', 'Cuando alguien añade una'],
  [
    'sharedChanged',
    'Cambios en notas compartidas',
    'Uno por nota, juntando los cambios de una hora',
  ],
  ['tasks', 'Tareas para ti', 'Cuando alguien te asigna una en un grupo'],
  ['showTitle', 'Enseñar el título', 'Si lo apagas, el aviso solo dice que tienes algo'],
];

const attempt = async (work: () => Promise<unknown>, failed: string) => {
  try {
    await work();
    return true;
  } catch (error) {
    if (!isSessionClosedError(error)) toast.error(getFriendlyErrorMessage(error, failed));
    return false;
  }
};

/** Qué avisa y dónde suena. Lo que se elige vale para toda la cuenta. */
export function PushSettings({ onInstall }: { onInstall: () => void }) {
  const { user } = useAuth();
  const { status, account, device } = usePush();
  const { busy, enable } = useEnablePush();
  const [removing, setRemoving] = useState<string | null>(null);
  const today = dayOf(useNow());
  const id = user?.id;
  useEffect(() => {
    if (id) void push.activate(id);
  }, [id]);

  if (!account || status === 'unavailable') return null;
  const { settings, devices } = account;
  const here = thisDevice();

  const remove = async (gone: string) => {
    setRemoving(gone);
    const done = await attempt(() => push.remove(gone), 'No se ha podido quitar');
    setRemoving(null);
    if (done)
      toast(
        gone === device
          ? `${here.replace('e', 'E')} ya no recibe avisos`
          : 'Ese aparato ya no recibe avisos',
        { id: 'push' }
      );
  };

  return (
    <section className="push-settings" aria-label="Avisos">
      <h2>Avisos</h2>
      <div className="phone-group">
        {status === 'on' || status === 'off' ? (
          <Switch
            label={`Avisos en ${here}`}
            detail={status === 'on' ? 'Activados' : 'Ahora solo te llega el correo'}
            on={status === 'on'}
            disabled={busy || removing !== null}
            onChange={wanted => void (wanted ? enable() : device && remove(device))}
          />
        ) : status === 'blocked' ? (
          <div className="push-blocked">
            <h3>{here.replace('e', 'E')} tiene los avisos bloqueados</h3>
            <PushBlocked />
          </div>
        ) : (
          <div className="phone-row">
            <span>
              Avisos en {here}
              <small>
                {status === 'install'
                  ? 'En el iPhone hace falta tener Olympus en la pantalla de inicio'
                  : 'Este navegador no puede recibirlos. Te llega el correo'}
              </small>
            </span>
            {status === 'install' && (
              <button type="button" onClick={onInstall}>
                Ver cómo
              </button>
            )}
          </div>
        )}
        {status === 'on' && (
          <div className="phone-row">
            <span>
              Probar
              <small>Te mando uno ahora mismo</small>
            </span>
            <button type="button" onClick={() => void sendTest()}>
              Enviar
            </button>
          </div>
        )}
      </div>

      {settings && devices.length > 0 && (
        <>
          <h3>Qué te avisa</h3>
          <div className="phone-group">
            {KINDS.map(([key, label, detail]) => (
              <Switch
                key={key}
                label={label}
                detail={detail}
                on={settings[key]}
                onChange={on =>
                  void attempt(() => push.configure({ [key]: on }), 'No se ha podido cambiar')
                }
              />
            ))}
          </div>
          <h3>Dónde suena</h3>
          <div className="phone-group">
            {devices.map(({ id: other, name, lastUsedAt }) => (
              <div className="phone-row" key={other}>
                <span>
                  {name}
                  <small>
                    {other === device
                      ? 'Este aparato. Activo ahora'
                      : `Último uso, ${dayName(dayOf(new Date(lastUsedAt)), today).toLowerCase()}`}
                  </small>
                </span>
                {other !== device && (
                  <button
                    type="button"
                    aria-label={`Quitar ${name}`}
                    disabled={removing !== null}
                    onClick={() => void remove(other)}
                  >
                    Quitar
                  </button>
                )}
              </div>
            ))}
          </div>
        </>
      )}
    </section>
  );
}
