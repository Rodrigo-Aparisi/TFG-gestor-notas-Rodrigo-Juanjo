import React, { useMemo, useState } from 'react';
import { diffLines } from 'diff';
import toast from 'react-hot-toast';
import { FaExclamationTriangle } from 'react-icons/fa';
import { useFolders } from '../../contexts/FoldersContext';
import { usePhone } from '../../hooks/usePhone';
import type { Pending } from '../../services/offline/db';
import type { Choice } from '../../services/offline/store';
import type { Note } from '../../types';
import { clientLogger } from '../../utils/clientLogger';
import { nameImages, nameLinks } from '../../utils/noteMarkdown';
import { noteTitle } from '../../utils/noteTitle';
import { LocalIcon } from '../LocalIcon';
import { shortMoment } from './uploads';
import '../../styles/phone.css';

const DONE: Record<Choice, string> = {
  both: 'Guardadas las dos, una al lado de la otra',
  mine: 'Se queda la de este dispositivo',
  other: 'Se queda la del otro dispositivo',
};
type Side = 'mine' | 'other';
interface Line {
  text: string;
  only: boolean;
}

const readable = (content: string) => nameLinks(nameImages(content));

/** Las líneas de cada lado, y cuáles no están en el otro. */
function sides(mine: string, other: string): Record<Side, Line[]> {
  const plain = (text: string) => text.split('\n').map(line => ({ text: line, only: false }));
  // Con un salto al final, la última línea se compara igual que las demás.
  const parts = diffLines(`${other}\n`, `${mine}\n`, { timeout: 300 });
  if (!parts) return { mine: plain(mine), other: plain(other) };
  const result: Record<Side, Line[]> = { mine: [], other: [] };
  parts.forEach(({ value, added, removed }) => {
    const lines = value.replace(/\n$/, '').split('\n');
    if (!removed) result.mine.push(...lines.map(text => ({ text, only: !!added })));
    if (!added) result.other.push(...lines.map(text => ({ text, only: !!removed })));
  });
  return result;
}

/** Una nota que cambió aquí y en otro sitio: las dos, y con cuál quedarse. */
export function ClashView({
  entry,
  other,
  onClose,
}: {
  entry: Pending;
  other: Note;
  onClose: () => void;
}) {
  const { store, sync } = usePhone();
  const { groups } = useFolders();
  const [side, setSide] = useState<Side>('mine');
  const [busy, setBusy] = useState(false);
  const lines = useMemo(
    () => sides(readable(entry.content), readable(other.content)),
    [entry.content, other.content]
  );
  const seen = side === 'mine' ? entry : other;
  const titles = entry.title !== other.title;

  const choose = async (choice: Choice) => {
    setBusy(true);
    try {
      // La que se separa va a la carpeta de la otra, para que se vean juntas.
      const folder = groups.find(group => !group.isDefault && group.noteIds.includes(entry.id));
      await store?.choose(entry.id, choice, undefined, folder?.id);
      toast.success(DONE[choice]);
      void sync?.request();
    } catch {
      clientLogger.error('No se pudo guardar la elección');
      toast.error('No se ha podido guardar. Inténtalo otra vez');
      setBusy(false);
    }
  };
  const tab = (value: Side, name: string, time: number) => (
    <button
      type="button"
      aria-pressed={side === value}
      data-autofocus={value === 'mine' ? '' : undefined}
      onClick={() => setSide(value)}
    >
      {name}
      <small>{shortMoment(time)}</small>
    </button>
  );

  return (
    <div className="note-editor">
      <div className="note-editor-header">
        <div className="note-editor-info">
          <p className="clash-label">
            <FaExclamationTriangle aria-hidden="true" />
            Cambió en dos sitios
          </p>
        </div>
        <button
          type="button"
          className="note-tool"
          aria-label="Cerrar nota"
          title="Cerrar nota"
          onClick={onClose}
        >
          <LocalIcon className="fas fa-times" />
        </button>
      </div>
      <div className="note-editor-body clash-body">
        <h2>
          {noteTitle(seen)}
          {titles && <small className="clash-only">Solo aquí</small>}
        </h2>
        <p>Mientras estabas sin conexión, esta nota cambió también en otro dispositivo.</p>
        <div className="clash-sides" role="group" aria-label="Qué versión ves">
          {tab('mine', 'Este dispositivo', entry.changed)}
          {tab('other', 'Otro dispositivo', Date.parse(other.updated_at))}
        </div>
        <div className="clash-text">
          {lines[side].map((line, index) => (
            <p key={index} className={line.only ? 'clash-line' : undefined}>
              {line.text}
              {line.only && <small className="clash-only">Solo aquí</small>}
            </p>
          ))}
        </div>
      </div>
      <div className="clash-choices">
        <button
          type="button"
          className="btn-primary"
          disabled={busy}
          onClick={() => void choose('both')}
        >
          Guardar las dos
        </button>
        <button type="button" disabled={busy} onClick={() => void choose('mine')}>
          Usar la de este dispositivo
        </button>
        <button type="button" disabled={busy} onClick={() => void choose('other')}>
          Usar la del otro dispositivo
        </button>
        <small>La que no uses queda en el historial de la nota.</small>
      </div>
    </div>
  );
}
