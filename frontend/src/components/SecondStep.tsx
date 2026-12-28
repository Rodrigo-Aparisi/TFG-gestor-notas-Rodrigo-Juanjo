import { useEffect, useRef, useState } from 'react';
import { secondStep, SecondStepSetup as Setup, SecondStepStatus } from '../services/secondStep';
import { isSessionClosedError } from '../services/tokenStore';
import { getErrorCode, getErrorStatus, getRequestErrorMessage } from '../utils/errorMessages';
import Dialog from './Dialog';
import { PasskeyForm } from './PasskeyForm';
import { RescueCodes, SecondStepSetup } from './SecondStepSetup';
import '../styles/readKeys.css';

const day = (iso: string) =>
  new Date(iso).toLocaleDateString('es-ES', { day: 'numeric', month: 'long', year: 'numeric' });

type Task =
  | { kind: 'start' | 'disable' | 'rescue' }
  | { kind: 'setup'; setup: Setup }
  | { kind: 'codes'; codes: string[] };

const TITLES: Record<Task['kind'], string> = {
  start: 'Encender el segundo paso',
  setup: 'Encender el segundo paso',
  disable: '¿Apagar el segundo paso?',
  rescue: 'Códigos de rescate nuevos',
  codes: 'Códigos de rescate nuevos',
};

/** El segundo paso de la cuenta. Si el servidor no lo ofrece, no pinta nada. */
export function SecondStep() {
  const [status, setStatus] = useState<SecondStepStatus>();
  const [task, setTask] = useState<Task | null>(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const live = useRef(true);
  const title = useRef<HTMLHeadingElement>(null);

  const load = async () => {
    setError('');
    try {
      const found = await secondStep.status();
      if (live.current) setStatus(found);
    } catch (e) {
      const code = getErrorStatus(e);
      if (!live.current || !code || code === 404 || isSessionClosedError(e)) return;
      setError(getRequestErrorMessage(e, 'No se ha podido saber si tienes el segundo paso.'));
    }
  };
  useEffect(() => {
    live.current = true;
    void load();
    return () => {
      live.current = false;
    };
  }, []);

  const open = (kind: 'start' | 'disable' | 'rescue') => {
    setMessage('');
    setTask({ kind });
  };
  const finish = (text: string, next: SecondStepStatus) => {
    if (!live.current) return;
    setStatus(next);
    setMessage(text);
    setTask(null);
    // Lo exacto lo sabe el servidor
    void load();
  };

  if (!error && !status?.available && !status?.enabled) return null;
  return (
    <div id="cuenta-segundo-paso" className="account-section">
      <h3 ref={title} tabIndex={-1}>
        Segundo paso
      </h3>
      <p className="read-keys-text">
        Además de la contraseña, al entrar se pide un código que solo tienes tú, en una aplicación
        de tu móvil. Con una passkey no hace falta.
      </p>
      {status?.enabled && (
        <>
          <p className="read-keys-text">
            <strong>Encendido{status.since ? ` desde el ${day(status.since)}` : ''}.</strong>{' '}
            {status.rescueLeft === 1
              ? 'Te queda 1 código de rescate.'
              : `Te quedan ${status.rescueLeft} códigos de rescate.`}
          </p>
          <div className="second-step-actions">
            <button type="button" className="btn" onClick={() => open('rescue')}>
              Códigos de rescate nuevos
            </button>
            <button type="button" className="btn" onClick={() => open('disable')}>
              Apagar
            </button>
          </div>
        </>
      )}
      {status && !status.enabled && status.available && (
        <button type="button" className="btn" onClick={() => open('start')}>
          Encender el segundo paso
        </button>
      )}
      <p className="read-keys-status" role="status">
        {message}
      </p>
      {error && (
        <p className="read-key-error" role="alert">
          {error}{' '}
          <button type="button" className="btn" onClick={() => void load()}>
            Reintentar
          </button>
        </p>
      )}

      {task && (
        <Dialog
          title={TITLES[task.kind]}
          onClose={() => setTask(null)}
          returnFocus={() => title.current}
        >
          {task.kind === 'start' && (
            <PasskeyForm
              key="start"
              text="Necesitas una aplicación de códigos en el móvil. Te avisaremos por correo cuando quede encendido."
              withPassword
              action="Seguir"
              failure="No se ha podido preparar el segundo paso."
              onSubmit={async (_, password, signal) => {
                const setup = await secondStep.start(password, signal);
                if (!signal.aborted) setTask({ kind: 'setup', setup });
                return true;
              }}
            />
          )}
          {task.kind === 'setup' && (
            <SecondStepSetup
              setup={task.setup}
              onDone={() =>
                finish('Segundo paso encendido.', {
                  available: true,
                  enabled: true,
                  since: null,
                  rescueLeft: task.setup.rescueCodes.length,
                })
              }
            />
          )}
          {task.kind === 'disable' && (
            <PasskeyForm
              key="disable"
              text="Tu contraseña volverá a bastar para entrar, y los códigos de rescate dejarán de servir."
              withPassword
              withCode
              danger
              action="Apagar el segundo paso"
              failure="No se ha podido apagar el segundo paso."
              onSubmit={async (_, password, __, code = '') => {
                try {
                  await secondStep.disable(password, code);
                } catch (e) {
                  // Si ya estaba apagado, el resultado es el que se quería
                  if (getErrorCode(e) !== 'SECOND_STEP_OFF') throw e;
                }
                finish('Segundo paso apagado.', {
                  available: !!status?.available,
                  enabled: false,
                  since: null,
                  rescueLeft: 0,
                });
                return true;
              }}
            />
          )}
          {task.kind === 'rescue' && (
            <PasskeyForm
              key="rescue"
              text="Los que tenías dejarán de servir en cuanto sigas."
              withPassword
              withCode
              action="Crear códigos nuevos"
              failure="No se han podido crear los códigos."
              onSubmit={async (_, password, __, code = '') => {
                const codes = await secondStep.newRescue(password, code);
                // Aunque se haya cerrado el diálogo: los anteriores ya no valen
                if (live.current) {
                  setTask({ kind: 'codes', codes });
                  void load();
                }
                return true;
              }}
            />
          )}
          {task.kind === 'codes' && (
            <div className="read-key-form">
              <p className="read-key-warning">
                Guárdalos fuera de este móvil. No se vuelven a enseñar.
              </p>
              <RescueCodes codes={task.codes} />
              <button type="button" className="btn btn-primary" onClick={() => setTask(null)}>
                Ya los he guardado
              </button>
            </div>
          )}
        </Dialog>
      )}
    </div>
  );
}
