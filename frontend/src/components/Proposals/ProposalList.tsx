import { useState } from 'react';
import toast from 'react-hot-toast';
import { FaBell, FaPen, FaStickyNote } from 'react-icons/fa';
import { Link } from 'react-router-dom';
import { useOffline } from '../../hooks/usePhone';
import type { MyProposal, Proposal } from '../../services/proposals';
import { isSessionClosedError } from '../../services/tokenStore';
import { getTimeAgo } from '../../utils/dateFormatter';
import { getFriendlyErrorMessage } from '../../utils/errorMessages';
import { noteTitle } from '../../utils/noteTitle';
import { ChangedText } from '../Notes/ChangedText';
import { UNDO_FAILED, useUndo } from './decisions';
import {
  kindText,
  noteLink,
  ownerName,
  personName,
  proposalName,
  proposalSummary,
} from './proposalText';
import { useWithdraw } from './useWithdraw';

const ICON = { change: FaPen, note: FaStickyNote, reminder: FaBell };

function About({ proposal, when }: { proposal: Proposal; when: string }) {
  const Icon = ICON[proposal.kind];
  return (
    <small className="proposal-kind">
      <Icon aria-hidden />
      {kindText(proposal)}
      <span>{when}</span>
    </small>
  );
}

/** Una que espera. Entera es un enlace a mirarla. */
export function WaitingCard({ proposal }: { proposal: Proposal }) {
  return (
    <li>
      <Link to={`/proposals?id=${proposal.id}`} className="proposal-card">
        <About proposal={proposal} when={getTimeAgo(proposal.createdAt)} />
        <b>{proposalName(proposal)}</b>
        <span className="proposal-summary">
          {proposal.by === 'person' && `${proposal.name} propone: `}
          {proposalSummary(proposal)}
        </span>
      </Link>
    </li>
  );
}

const outcome = ({ state, decidedBy, decider, name }: Proposal) => {
  if (state === 'undone') return decider ? `Lo deshizo ${personName(decider)}` : 'Deshecho';
  if (decidedBy === 'level') return `Lo hizo ${name}`;
  return `De ${name}, ${decider ? `lo aceptó ${personName(decider)}` : 'lo aceptaste tú'}`;
};

/** Una ya hecha, con lo que cambió y cómo volver atrás mientras se pueda. */
export function DoneCard({ proposal }: { proposal: Proposal }) {
  const { kind, state, title, content, base, note } = proposal;
  const offline = useOffline();
  const { refresh, undo } = useUndo();
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const name = proposalName(proposal);
  const undoIt = async () => {
    setBusy(true);
    try {
      toast.success(await undo(proposal));
    } catch (error) {
      if (isSessionClosedError(error)) return;
      toast.error(getFriendlyErrorMessage(error, UNDO_FAILED));
    }
    setBusy(false);
    refresh();
  };
  return (
    <li className="proposal-card">
      <About proposal={proposal} when={getTimeAgo(proposal.decidedAt ?? proposal.createdAt)} />
      <b>{name}</b>
      <span className="proposal-summary">
        {outcome(proposal)}
        {kind === 'reminder' && `. ${proposalSummary(proposal)}`}
      </span>
      <div className="proposal-actions">
        {note && !note.trashed && (
          <Link
            to={noteLink(proposal, note.id, 'notes')}
            className="btn"
            aria-label={`Abrir la nota ${name}`}
          >
            Abrir la nota
          </Link>
        )}
        {kind === 'change' && state === 'accepted' && (
          <button type="button" className="btn" aria-expanded={open} onClick={() => setOpen(!open)}>
            Qué cambió
          </button>
        )}
        {proposal.undoable && (
          <button
            type="button"
            className="btn"
            aria-label={`Deshacer ${name}`}
            disabled={busy || offline}
            onClick={() => void undoIt()}
          >
            Deshacer
          </button>
        )}
      </div>
      {open && <ChangedText now={{ title, content: content ?? '' }} before={base} />}
    </li>
  );
}

const ANSWER = {
  waiting: (owner: string) => `Espera a ${owner}`,
  accepted: (owner: string) => `Aceptada por ${owner}`,
  rejected: (owner: string) => `No aceptada por ${owner}`,
};

/** Una que he hecho yo en la nota de otra persona. */
export function MineCard({ proposal }: { proposal: MyProposal }) {
  const { state, group, note, createdAt, decidedAt } = proposal;
  const offline = useOffline();
  const { busy, withdraw } = useWithdraw();
  const name = note ? noteTitle(note) : 'Una nota que ya no ves';
  return (
    <li className="proposal-card">
      <small className="proposal-kind">
        <FaPen aria-hidden />
        {kindText({ kind: 'change', group })}
        <span>{getTimeAgo(decidedAt ?? createdAt)}</span>
      </small>
      <b>{name}</b>
      <span className="proposal-summary">{ANSWER[state](ownerName(proposal))}</span>
      <div className="proposal-actions">
        {note && (
          <Link
            to={noteLink(proposal, note.id, 'groups')}
            className="btn"
            aria-label={`Abrir la nota ${name}`}
          >
            Abrir la nota
          </Link>
        )}
        {state === 'waiting' && (
          <button
            type="button"
            className="btn"
            aria-label={`Retirar la propuesta de ${name}`}
            disabled={busy || offline}
            onClick={() => void withdraw(proposal)}
          >
            Retirarla
          </button>
        )}
      </div>
    </li>
  );
}
