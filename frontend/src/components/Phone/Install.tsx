import React, { useState, useSyncExternalStore } from 'react';
import toast from 'react-hot-toast';
import { installApp } from '../../services/installApp';
import { clientLogger } from '../../utils/clientLogger';
import Dialog from '../Dialog';
import '../../styles/phone.css';

const STEPS = {
  apple: ['Toca Compartir en el navegador', 'Elige Añadir a pantalla de inicio'],
  menu: ['Abre el menú del navegador', 'Elige Instalar app o Añadir a pantalla de inicio'],
};

/** Instalar Olympus: con la ventana del navegador donde la hay, y si no, con los pasos. */
export function useInstall() {
  useSyncExternalStore(installApp.subscribe, installApp.snapshot);
  const [steps, setSteps] = useState<string[]>();
  const install = async () => {
    const way = installApp.way();
    if (way !== 'button') return setSteps(STEPS[way]);
    try {
      await installApp.ask();
    } catch (error) {
      clientLogger.error('No se pudo abrir la instalación', error);
      setSteps(STEPS.menu);
    }
  };
  const close = () => setSteps(undefined);
  const dialog = steps && (
    <Dialog title="Instalar Olympus" onClose={close} sheet>
      <ol className="install-steps">
        {steps.map(step => (
          <li key={step}>{step}</li>
        ))}
      </ol>
      <button type="button" className="phone-wide" onClick={close}>
        Entendido
      </button>
    </Dialog>
  );
  return { installed: installApp.installed(), offered: installApp.offered(), install, dialog };
}

/** En Notas, una sola vez: que se puede tener como app. */
export function InstallNotice() {
  const { offered, install, dialog } = useInstall();
  return (
    <>
      {offered && (
        <section className="install-notice" aria-label="Instalar Olympus">
          <h2>Ten Olympus en tu móvil</h2>
          <p>Se abre como una app y tus notas están aunque no haya conexión.</p>
          <div>
            <button
              type="button"
              onClick={() => {
                installApp.dismiss();
                toast('Puedes instalarla cuando quieras desde Más', { id: 'install' });
              }}
            >
              Ahora no
            </button>
            <button
              type="button"
              className="btn-primary"
              onClick={() => {
                installApp.dismiss();
                void install();
              }}
            >
              Instalar
            </button>
          </div>
        </section>
      )}
      {dialog}
    </>
  );
}
