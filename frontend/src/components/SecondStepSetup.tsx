import { FormEvent, useEffect, useRef, useState } from 'react';
import { secondStep, SecondStepSetup as Setup } from '../services/secondStep';
import { isSessionClosedError } from '../services/tokenStore';
import { getErrorCode, getRequestErrorMessage } from '../utils/errorMessages';
import { CopyRow } from './CopyRow';
import { FieldError } from './FieldError';
import { codeReady } from './SecondStepCode';

/** El secreto dibujado para la cámara de otro móvil. Se dibuja aquí: no sale del navegador. */
function QrCode({ text }: { text: string }) {
  const [qr, setQr] = useState<{ size: number; path: string }>();
  useEffect(() => {
    let live = true;
    void import('uqr')
      .then(({ encode }) => {
        const { size, data } = encode(text, { border: 4, ecc: 'M' });
        const path = data
          .flatMap((row, y) => row.map((dark, x) => (dark ? `M${x} ${y}h1v1h-1z` : '')))
          .join('');
        if (live) setQr({ size, path });
      })
      // Sin dibujo quedan el enlace y la clave escrita
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [text]);
  if (!qr) return null;
  return (
    <svg
      className="second-step-qr"
      viewBox={`0 0 ${qr.size} ${qr.size}`}
      role="img"
      aria-label="Código QR para tu aplicación de códigos"
      shapeRendering="crispEdges"
    >
      <rect width={qr.size} height={qr.size} fill="#fff" />
      <path d={qr.path} fill="#000" />
    </svg>
  );
}

export const RescueCodes = ({ codes }: { codes: string[] }) => (
  <CopyRow
    label="Tus diez códigos de rescate. Cada uno vale una sola vez"
    button="Copiar los códigos"
    text={codes.join('\n')}
  />
);

/** Los pasos entre pedir el segundo paso y tenerlo encendido. */
export function SecondStepSetup({ setup, onDone }: { setup: Setup; onDone: () => void }) {
  const [code, setCode] = useState('');
  const [rescueCode, setRescueCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [codeError, setCodeError] = useState('');
  const [rescueError, setRescueError] = useState('');
  const [error, setError] = useState('');
  const codeInput = useRef<HTMLInputElement>(null);
  const rescueInput = useRef<HTMLInputElement>(null);
  const start = useRef<HTMLParagraphElement>(null);
  // El formulario de la contraseña, que tenía el foco, acaba de desaparecer
  useEffect(() => start.current?.focus(), []);

  const ready = codeReady(code) && !!rescueCode.trim();
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!ready || busy) return;
    setBusy(true);
    setCodeError('');
    setRescueError('');
    setError('');
    try {
      await secondStep.confirm(code, rescueCode);
      onDone();
      return;
    } catch (e) {
      if (isSessionClosedError(e)) return;
      const reason = getErrorCode(e);
      // Ya se encendió y lo que se perdió fue la respuesta
      if (reason === 'SECOND_STEP_ON') {
        onDone();
        return;
      }
      const text = getRequestErrorMessage(e, 'No se ha podido encender el segundo paso.');
      if (reason === 'SECOND_STEP_WRONG') {
        setCodeError(text);
        setCode('');
        codeInput.current?.focus();
      } else if (reason === 'SECOND_STEP_RESCUE_WRONG') {
        setRescueError(text);
        rescueInput.current?.focus();
      } else setError(text);
    }
    setBusy(false);
  };

  return (
    <form className="read-key-form" onSubmit={submit}>
      <p ref={start} tabIndex={-1} className="read-key-warning">
        Todavía no está encendido. Faltan estos tres pasos.
      </p>
      <ol className="read-key-steps">
        <li>
          <p>
            Añade Olympus a una aplicación de códigos, como Contraseñas de Apple o Google
            Authenticator.
          </p>
          <a className="btn" href={setup.uri}>
            Abrir en este dispositivo
          </a>
          <p>Si la tienes en otro móvil, enfoca este código con ella.</p>
          <QrCode text={setup.uri} />
          <CopyRow
            label="O escribe esta clave a mano"
            button="Copiar la clave"
            text={setup.secret}
          />
        </li>
        <li>
          <RescueCodes codes={setup.rescueCodes} />
          <p>
            Guárdalos fuera de este móvil: son la forma de entrar si lo pierdes. No se vuelven a
            enseñar.
          </p>
        </li>
        <li>
          <p>Comprueba que las dos cosas funcionan.</p>
          <div className="read-key-field">
            <label htmlFor="second-step-code">El código que ves ahora en la aplicación</label>
            <input
              id="second-step-code"
              ref={codeInput}
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={40}
              value={code}
              aria-invalid={!!codeError}
              aria-describedby={codeError ? 'second-step-code-error' : undefined}
              onChange={e => {
                setCode(e.target.value);
                setCodeError('');
              }}
            />
            <FieldError id="second-step-code-error" text={codeError} />
          </div>
          <div className="read-key-field">
            <label htmlFor="second-step-rescue">
              Uno de los códigos de rescate que has guardado
            </label>
            <input
              id="second-step-rescue"
              ref={rescueInput}
              autoComplete="off"
              autoCapitalize="characters"
              autoCorrect="off"
              spellCheck={false}
              maxLength={40}
              value={rescueCode}
              aria-invalid={!!rescueError}
              aria-describedby={`second-step-rescue-help${rescueError ? ' second-step-rescue-error' : ''}`}
              onChange={e => {
                setRescueCode(e.target.value);
                setRescueError('');
              }}
            />
            <small id="second-step-rescue-help">Es solo una comprobación: no se gasta.</small>
            <FieldError id="second-step-rescue-error" text={rescueError} />
          </div>
        </li>
      </ol>
      {error && (
        <p className="read-key-error" role="alert">
          {error}
        </p>
      )}
      <p>Al encenderlo se cierra tu sesión en los demás aparatos. Tendrás que volver a entrar.</p>
      <button type="submit" className="btn btn-primary" disabled={!ready || busy} aria-busy={busy}>
        Encender
      </button>
    </form>
  );
}
