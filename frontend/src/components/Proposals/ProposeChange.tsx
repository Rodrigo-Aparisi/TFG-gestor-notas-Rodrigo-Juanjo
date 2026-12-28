import { useEffect, useId, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { FaExclamationTriangle } from 'react-icons/fa';
import { useProposals } from '../../contexts/ProposalsContext';
import { useOffline, useWhyNot } from '../../hooks/usePhone';
import { noteInConflict, proposalService } from '../../services/proposals';
import { isSessionClosedError } from '../../services/tokenStore';
import { getRequestErrorMessage } from '../../utils/errorMessages';
import { FormattedText } from '../FormattedText';
import { TextFields } from './TextFields';
import { isTyped, Proposing, Writing } from './useProposing';
import { useWithdraw } from './useWithdraw';
import '../../styles/proposals.css';

/** Al pie de la nota: proponer un cambio, o el que ya espera. */
export function ProposeBar({
  owner,
  proposing: { waiting, unsent, ready, begin },
  focus,
}: {
  owner: string;
  proposing: Proposing;
  /** Se vuelve de escribir: el foco va al botón que lo abrió. */
  focus: boolean;
}) {
  const offline = useOffline();
  const { busy, withdraw } = useWithdraw();
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (focus) button.current?.focus();
  }, [focus]);
  if (!ready) return null;
  let label = waiting ? 'Verla o cambiarla' : 'Proponer un cambio';
  if (unsent) label = 'Seguir con lo que escribías';
  return (
    <div className="propose-bar">
      {waiting && <p>Tu propuesta espera a {owner}</p>}
      <button ref={button} type="button" className="btn" onClick={() => begin()}>
        {label}
      </button>
      {waiting && (
        <button
          type="button"
          className="btn"
          disabled={busy || offline}
          onClick={() => void withdraw(waiting)}
        >
          Retirarla
        </button>
      )}
    </div>
  );
}

/**
 * El texto de la nota, aparte de los borradores: aquí nada se guarda como edición, solo se envía a
 * quien decide.
 */
export function ProposeChange({
  place,
  noteId,
  owner,
  draft,
  proposing: { change, close, leave },
}: {
  place: 'shared' | 'group';
  noteId: string;
  owner: string;
  draft: Writing;
  proposing: Proposing;
}) {
  const { reload } = useProposals();
  const offline = useOffline();
  const whyNot = useWhyNot('Sin conexión no se puede enviar.');
  const nowId = useId();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);

  const { title, content, reason, version, now } = draft;
  const typed = isTyped(draft);
  useEffect(() => {
    if (!typed) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [typed]);

  const send = async () => {
    setBusy(true);
    setError('');
    try {
      await proposalService.send(place, noteId, {
        version,
        title,
        content,
        ...(reason.trim() && { reason: reason.trim() }),
      });
    } catch (failure) {
      if (isSessionClosedError(failure)) return;
      const note = noteInConflict(failure);
      if (note) change({ now: note, version: note.version });
      setError(
        note
          ? 'La nota ha cambiado mientras escribías y no se ha enviado nada. Lo tuyo sigue aquí.'
          : getRequestErrorMessage(failure, 'No se ha podido enviar. Inténtalo de nuevo.')
      );
      setBusy(false);
      return;
    }
    toast.success(`Propuesta enviada a ${owner}`);
    await reload();
    close();
  };

  return (
    <section className="propose" aria-busy={busy}>
      <div className="propose-body">
        <h2 ref={heading} tabIndex={-1}>
          Proponer un cambio
        </h2>
        <p className="proposal-hint">La nota no cambia hasta que {owner} lo acepte.</p>
        {now && (
          <div className="proposal-box proposal-warning">
            <FaExclamationTriangle aria-hidden />
            <p>
              <b>La nota ha cambiado</b>
              Debajo tienes cómo está ahora. Pon en tu texto lo que quieras conservar de ella.
            </p>
          </div>
        )}
        <fieldset className="propose-fields" disabled={busy}>
          <TextFields text={{ title, content }} onChange={change} rows={10} />
          <label className="proposal-field">
            Por qué (opcional)
            <input
              type="text"
              value={reason}
              maxLength={300}
              onChange={event => change({ reason: event.target.value })}
            />
          </label>
        </fieldset>
        {now && (
          <section aria-labelledby={nowId} className="proposal-now">
            <h2 id={nowId}>Así está la nota ahora</h2>
            {now.title && <b>{now.title}</b>}
            <div>
              <FormattedText text={now.content} />
            </div>
          </section>
        )}
      </div>
      <div className="proposal-foot">
        {offline && <p role="status">{whyNot} Lo escrito sigue aquí.</p>}
        {error && <p role="alert">{error}</p>}
        <button type="button" className="btn" disabled={busy} onClick={() => void leave()}>
          Cancelar
        </button>
        <button
          type="button"
          className="btn btn-primary"
          disabled={busy || offline || !typed}
          onClick={() => void send()}
        >
          Enviar a {owner}
        </button>
      </div>
    </section>
  );
}
