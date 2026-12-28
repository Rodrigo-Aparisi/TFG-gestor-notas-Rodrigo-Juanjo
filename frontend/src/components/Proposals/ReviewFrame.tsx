import React, { useEffect, useRef } from 'react';
import { FaArrowLeft, FaMagic, FaUser } from 'react-icons/fa';
import { Link } from 'react-router-dom';
import { useOffline } from '../../hooks/usePhone';
import type { Accepted, NoteNow, Proposal } from '../../services/proposals';
import { getTimeAgo } from '../../utils/dateFormatter';
import { useDecision } from './decisions';

/** Lo común al mirar una propuesta: quién la hace y por qué, y las dos decisiones. */
export function ReviewFrame({
  proposal,
  title,
  accept,
  body,
  onConflict,
  onFolderGone,
  children,
}: {
  proposal: Proposal;
  title: string;
  accept: string;
  /** Lo que se acepta, o nada si como está no se puede aceptar. */
  body: Accepted | undefined;
  onConflict?: (note: NoteNow) => void;
  onFolderGone?: () => void;
  children: React.ReactNode;
}) {
  const offline = useOffline();
  const decision = useDecision(proposal, onConflict, onFolderGone);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  const pressed = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (decision.busy) return;
    // El botón pulsado se desactiva mientras se guarda y el navegador le quita el foco.
    if (pressed.current && document.activeElement === document.body) {
      pressed.current.focus();
      if (document.activeElement === document.body) heading.current?.focus();
    }
    pressed.current = null;
  }, [decision.busy]);
  const stopped = offline || decision.busy || decision.over;
  return (
    <section className="proposal-review" aria-busy={decision.busy}>
      <Link to="/proposals" className="proposal-back">
        <FaArrowLeft aria-hidden />
        Volver a las propuestas
      </Link>
      <h1 ref={heading} tabIndex={-1}>
        {title}
      </h1>
      <div className="proposal-box">
        {proposal.by === 'person' ? <FaUser aria-hidden /> : <FaMagic aria-hidden />}
        <p>
          <b>
            {proposal.name}, {getTimeAgo(proposal.createdAt)}
            {proposal.group && `, en ${proposal.group.name}`}
          </b>
          {proposal.reason ?? 'No ha dicho por qué.'}
        </p>
      </div>
      <fieldset className="propose-fields" disabled={decision.busy}>
        {children}
      </fieldset>
      <div className="proposal-foot">
        {decision.error && <p role="alert">{decision.error}</p>}
        <button
          type="button"
          className="btn"
          disabled={stopped}
          onClick={event => {
            pressed.current = event.currentTarget;
            void decision.reject();
          }}
        >
          Rechazar
        </button>
        <button
          type="button"
          className="btn btn-primary"
          disabled={stopped || !body}
          onClick={event => {
            pressed.current = event.currentTarget;
            if (body) void decision.accept(body);
          }}
        >
          {accept}
        </button>
      </div>
    </section>
  );
}
