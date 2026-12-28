import { useState } from 'react';
import { FaCheckSquare, FaRegSquare } from 'react-icons/fa';
import { useNoteLinks } from '../../hooks/useNoteLinks';
import type { ChangeLine } from '../../utils/changeLines';
import { nameImages, nameLinks } from '../../utils/noteMarkdown';

const readable = (text: string) => nameLinks(nameImages(text));

/** Una línea que entra o sale. Tocarla la deja fuera o la vuelve a meter. */
export function ChangeToggle({
  kind,
  label,
  text,
  on,
  onToggle,
}: {
  kind: 'in' | 'out';
  label: string;
  text: string;
  on: boolean;
  onToggle: () => void;
}) {
  const shown = readable(text);
  return (
    <button
      type="button"
      className={`change-line change-${kind}`}
      aria-pressed={on}
      aria-label={`${label}: ${shown.trim() || 'línea en blanco'}`}
      onClick={onToggle}
    >
      <span aria-hidden>{kind === 'in' ? '+' : '−'}</span>
      <span className="change-text">{shown}</span>
      {on ? <FaCheckSquare aria-hidden /> : <FaRegSquare aria-hidden />}
    </button>
  );
}

/** Más líneas iguales que estas seguidas se pliegan: en una nota larga, lo que cambia no se ve. */
const FOLD = 8;
const EDGE = 2;

/** La nota de ahora con lo que la propuesta mete y saca. */
export function ChangeLines({
  lines,
  chosen,
  onToggle,
}: {
  lines: ChangeLine[];
  chosen: (line: ChangeLine) => boolean;
  onToggle: (line: ChangeLine) => void;
}) {
  useNoteLinks();
  const [unfolded, setUnfolded] = useState(false);
  const runs: ChangeLine[][] = [];
  for (const line of lines) {
    const last = runs[runs.length - 1];
    if (last && line.kind === 'same' && last[0].kind === 'same') last.push(line);
    else runs.push([line]);
  }
  const plain = (same: ChangeLine[]) =>
    same.map(({ id, rows }) => (
      <p key={id} className="change-same">
        {readable(rows[0])}
      </p>
    ));
  return (
    <div className="change-lines">
      {runs.map(run => {
        const [line] = run;
        if (line.kind !== 'same')
          return (
            <ChangeToggle
              key={line.id}
              kind={line.kind}
              label={line.kind === 'in' ? 'Entra' : 'Sale'}
              text={line.rows.join('\n')}
              on={chosen(line)}
              onToggle={() => onToggle(line)}
            />
          );
        if (unfolded || run.length <= FOLD) return plain(run);
        return [
          ...plain(run.slice(0, EDGE)),
          <button
            key={`fold-${line.id}`}
            type="button"
            className="change-fold"
            onClick={() => setUnfolded(true)}
          >
            Ver {run.length - 2 * EDGE} líneas iguales
          </button>,
          ...plain(run.slice(-EDGE)),
        ];
      })}
    </div>
  );
}
