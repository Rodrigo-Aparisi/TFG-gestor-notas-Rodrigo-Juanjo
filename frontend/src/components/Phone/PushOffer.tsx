import { useState } from 'react';
import toast from 'react-hot-toast';
import { thisDevice, useEnablePush } from '../../hooks/useEnablePush';
import { usePush } from '../../hooks/usePush';
import { deviceName } from '../../services/push';
import Dialog from '../Dialog';
import { useInstall } from './Install';
import '../../styles/phone.css';

const DISMISSED = 'olympus.push-offer';

const unblockSteps = (name = deviceName()) =>
  /^Android/.test(name)
    ? 'Mantén pulsado el icono de Olympus, Información, Notificaciones, Permitir.'
    : /^iP/.test(name)
      ? 'Ajustes, Notificaciones, Olympus, Permitir notificaciones.'
      : 'Pulsa el icono que hay junto a la dirección de la página, Notificaciones, Permitir.';

/** El sistema los tiene prohibidos: desde aquí solo se puede decir dónde se cambia. */
export function PushBlocked() {
  const { busy, enable } = useEnablePush();
  return (
    <>
      <p>{unblockSteps()}</p>
      <p className="phone-note">Mientras tanto, tus recordatorios te llegan por correo.</p>
      <button type="button" className="phone-wide" disabled={busy} onClick={() => void enable()}>
        Ya lo he cambiado
      </button>
    </>
  );
}

/** En Recordatorios, mientras aquí no suenen: se explica antes de que pregunte el sistema. */
export function PushOffer() {
  const { status } = usePush();
  const { install, dialog } = useInstall();
  const { busy, enable } = useEnablePush();
  const [dismissed, setDismissed] = useState(() => localStorage.getItem(DISMISSED) !== null);
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  const title = `Que te avise ${thisDevice()}`;
  const blocked = status === 'blocked';

  return (
    <>
      {!dismissed && (status === 'off' || status === 'install') && (
        <section className="install-notice" aria-label={title}>
          <h2>{title}</h2>
          <p>Ahora los avisos solo llegan por correo.</p>
          <div>
            <button type="button" className="btn-primary" onClick={() => setOpen(true)}>
              Activar
            </button>
          </div>
        </section>
      )}
      {open && status !== 'on' && (
        <Dialog
          title={blocked ? `${thisDevice().replace('e', 'E')} tiene los avisos bloqueados` : title}
          onClose={close}
          sheet
        >
          {blocked ? (
            <PushBlocked />
          ) : (
            <>
              <p className="phone-note">
                Un recordatorio sonará aquí a su hora, aunque Olympus esté cerrada. Eliges qué avisa
                y lo apagas cuando quieras.
              </p>
              {status === 'install' && (
                <p className="phone-note">
                  En el iPhone hace falta tener Olympus en la pantalla de inicio y abrirla desde
                  allí.
                </p>
              )}
              <div className="push-choices">
                <button
                  type="button"
                  className="btn-primary phone-wide"
                  disabled={busy}
                  onClick={() => {
                    if (status !== 'install')
                      return void enable().then(
                        result => (result === 'on' || result === 'dismissed') && close()
                      );
                    close();
                    void install();
                  }}
                >
                  {status === 'install' ? 'Ver cómo ponerla' : 'Activar avisos'}
                </button>
                <button
                  type="button"
                  className="phone-wide"
                  onClick={() => {
                    localStorage.setItem(DISMISSED, 'visto');
                    setDismissed(true);
                    close();
                    toast('Puedes activarlos cuando quieras en En este dispositivo', {
                      id: 'push',
                    });
                  }}
                >
                  Ahora no
                </button>
              </div>
            </>
          )}
        </Dialog>
      )}
      {dialog}
    </>
  );
}
