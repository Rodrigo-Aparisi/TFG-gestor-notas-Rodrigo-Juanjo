import React, { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { OfflineStrip } from '../components/Phone/OfflineStrip';
import type { Drafts } from '../components/Proposals/decisions';
import { DoneCard, MineCard, WaitingCard } from '../components/Proposals/ProposalList';
import { ReviewChange } from '../components/Proposals/ReviewChange';
import { ReviewNote } from '../components/Proposals/ReviewNote';
import { ReviewReminder } from '../components/Proposals/ReviewReminder';
import { useProposals } from '../contexts/ProposalsContext';
import type { Proposal } from '../services/proposals';
import '../styles/proposals.css';

const REVIEW = { change: ReviewChange, note: ReviewNote, reminder: ReviewReminder };

/** Lo que me proponen, para decidirlo de una en una, lo que ya se ha hecho y lo que propongo yo. */
const Proposals: React.FC = () => {
  const { waiting, done, mine = [], failed, reload } = useProposals();
  const [params] = useSearchParams();
  const id = params.get('id');
  const [drafts] = useState<Drafts>(() => new Map());
  // Como estaba al abrirla: una recarga de fondo no puede cambiar lo que se está mirando.
  const [open, setOpen] = useState<Proposal>();
  if (open?.id !== (id ?? undefined)) {
    const found = waiting?.find(proposal => proposal.id === id);
    if (found !== open) setOpen(found);
  }

  // Al entrar se piden otra vez, si no se están pidiendo ya: se llega aquí desde un aviso.
  const [known] = useState(!!waiting || failed);
  useEffect(() => {
    if (known) void reload();
  }, [known, reload]);

  const heading = useRef<HTMLHeadingElement>(null);
  const looked = useRef(false);
  const looking = !!id;
  useEffect(() => {
    if (looked.current && !looking) heading.current?.focus();
    looked.current = looking;
  }, [looking]);

  const Review = open && REVIEW[open.kind];
  return (
    <div className="proposals-page">
      <OfflineStrip detail="Hace falta conexión para decidir. Nada de esto se guarda para después." />
      {open && Review ? (
        <Review key={open.id} proposal={open} drafts={drafts} />
      ) : (
        <>
          <h1 ref={heading} tabIndex={-1}>
            Propuestas
            {!!waiting?.length && <span className="proposal-count">{waiting.length}</span>}
          </h1>
          {id && waiting && !open && <p role="status">Esa propuesta ya no está esperando.</p>}
          {failed && (
            <div role="alert" className="proposal-failed">
              <p>No se han podido traer las propuestas.</p>
              <button type="button" className="btn" onClick={() => void reload()}>
                Reintentar
              </button>
            </div>
          )}
          {!waiting && !failed && <p role="status">Cargando...</p>}
          {waiting?.length === 0 && (
            <p className="proposal-hint">
              Nada que mirar. Cuando un asistente u otra persona te proponga algo, estará aquí.
            </p>
          )}
          {!!waiting?.length && (
            <>
              <ul aria-label="Esperan" className="proposal-list">
                {waiting.map(proposal => (
                  <WaitingCard key={proposal.id} proposal={proposal} />
                ))}
              </ul>
              <p className="proposal-hint">
                Cada una se mira por separado. Las que no toques caducan a los 30 días.
              </p>
            </>
          )}
          {mine.length > 0 && (
            <>
              <h2 id="proposals-mine">Las tuyas</h2>
              <ul aria-labelledby="proposals-mine" className="proposal-list">
                {mine.map(proposal => (
                  <MineCard key={proposal.id} proposal={proposal} />
                ))}
              </ul>
            </>
          )}
          {done.length > 0 && (
            <>
              <h2 id="proposals-done">Hecho hace poco</h2>
              <ul aria-labelledby="proposals-done" className="proposal-list">
                {done.map(proposal => (
                  <DoneCard key={proposal.id} proposal={proposal} />
                ))}
              </ul>
            </>
          )}
        </>
      )}
    </div>
  );
};

export default Proposals;
