import { FormEvent, ReactNode, useEffect, useRef, useState } from 'react';
import { codeReady, SecondStepCode } from '../SecondStepCode';

interface SecondStepEntryProps {
  busy: boolean;
  error: ReactNode;
  onSubmit: (code: string) => Promise<void>;
  onBack: () => void;
}

/** Lo que se pide después de la contraseña a quien tiene encendido el segundo paso. */
export function SecondStepEntry({ busy, error, onSubmit, onBack }: SecondStepEntryProps) {
  const [code, setCode] = useState('');
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => input.current?.focus(), []);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!codeReady(code) || busy) return;
    await onSubmit(code);
    // Si sigue aquí, ese código no ha servido
    setCode('');
    input.current?.focus();
  };

  return (
    <>
      <h1>Segundo paso</h1>
      <form onSubmit={submit}>
        <p>Tu contraseña es correcta. Escribe ahora el código para terminar de entrar.</p>
        <SecondStepCode
          id="login-code"
          className="input-box"
          value={code}
          onChange={setCode}
          input={input}
        />
        {error}
        <button
          type="submit"
          disabled={busy || !codeReady(code)}
          aria-busy={busy}
          className="btn btn-primary"
        >
          Entrar
        </button>
        <div className="linkTxt">
          <button type="button" className="login-link" onClick={onBack}>
            Volver
          </button>
        </div>
      </form>
    </>
  );
}
