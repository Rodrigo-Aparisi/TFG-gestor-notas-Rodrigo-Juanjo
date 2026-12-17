import React from 'react';
import { GroupInvitation } from '../../services/groupInvitations';
type Props = {
  items: GroupInvitation[];
  busy: boolean;
  error: string;
  onAnswer: (id: string, action: 'accept' | 'reject') => Promise<void>;
};
export function IncomingInvitations({ items, busy, error, onAnswer }: Props) {
  return (
    <section aria-label="Invitaciones recibidas">
      <h2>Invitaciones recibidas</h2>
      {error && <p role="alert">{error}</p>}
      {!items.length && <p>No tienes invitaciones</p>}
      <ul>
        {items.map(i => (
          <li key={i.id}>
            <span>
              {i.group_name}: {i.state}
            </span>
            {i.state === 'pendiente' && (
              <>
                <button
                  disabled={busy}
                  onClick={() => void onAnswer(i.id, 'accept')}
                  aria-label={'Aceptar invitación a ' + i.group_name}
                >
                  Aceptar
                </button>
                <button
                  disabled={busy}
                  onClick={() => void onAnswer(i.id, 'reject')}
                  aria-label={'Rechazar invitación a ' + i.group_name}
                >
                  Rechazar
                </button>
              </>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
