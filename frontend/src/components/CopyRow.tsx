import { useId, useRef, useState } from 'react';
import '../styles/readKeys.css';

/** Un texto para pegar en otro programa. Si el navegador no deja copiar, queda seleccionado. */
export function CopyRow({ label, button, text }: { label: string; button: string; text: string }) {
  const id = useId();
  const field = useRef<HTMLTextAreaElement>(null);
  const [result, setResult] = useState('');
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setResult('Copiado.');
    } catch {
      field.current?.focus();
      field.current?.select();
      setResult('Está seleccionado: cópialo con el teclado o el menú.');
    }
  };
  return (
    <div className="read-key-copy">
      <label htmlFor={id}>{label}</label>
      <textarea
        id={id}
        ref={field}
        readOnly
        rows={Math.max(text.split('\n').length, Math.min(5, Math.ceil(text.length / 44)))}
        value={text}
        spellCheck={false}
        onFocus={e => e.target.select()}
      />
      <button type="button" className="btn" onClick={() => void copy()}>
        {button}
      </button>
      <span role="status">{result}</span>
    </div>
  );
}
