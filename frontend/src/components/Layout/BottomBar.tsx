import { Link, useNavigate } from 'react-router-dom';
import { FaBell, FaEllipsisH, FaPlus, FaStickyNote, FaUsers } from 'react-icons/fa';
import { useProposals } from '../../contexts/ProposalsContext';
import { useHold } from '../../hooks/useHold';
import { ActionMenu } from '../ActionMenu';
import type { BarProps } from './Navigation';

const UNDER_MORE: Record<string, string> = {
  '/trash': 'Papelera',
  '/settings': 'Mi cuenta',
  '/quick-capture': 'Captura rápida',
  '/phone': 'En este dispositivo',
  '/templates': 'Plantillas',
  '/proposals': 'Propuestas',
};

/** La barra inferior del móvil: lo de cada día al alcance del pulgar y el resto en "Más". */
export function BottomBar({
  page,
  onNewNote,
  onHoldNew,
  onNewReminder,
  onLogout,
}: BarProps & { onNewReminder: () => void; onLogout: () => void }) {
  const navigate = useNavigate();
  const inReminders = page === '/reminders';
  const hold = useHold(onNewNote, onHoldNew);
  const { waiting = [], done, mine = [] } = useProposals();
  const current = (path: string) => (page === path ? 'page' : undefined);
  return (
    <nav className="bottom-bar" aria-label="Principal, en el móvil">
      <Link to="/notes" className="bottom-item" aria-current={current('/notes')}>
        <FaStickyNote aria-hidden />
        <span>Notas</span>
      </Link>
      <Link to="/reminders" className="bottom-item" aria-current={current('/reminders')}>
        <FaBell aria-hidden />
        <span>Recordatorios</span>
      </Link>
      <button
        type="button"
        className="btn-primary bottom-new"
        aria-label={inReminders ? 'Nuevo recordatorio' : 'Nueva nota'}
        {...(inReminders ? { onClick: onNewReminder } : hold)}
      >
        <FaPlus aria-hidden />
      </button>
      <Link to="/groups" className="bottom-item" aria-current={current('/groups')}>
        <FaUsers aria-hidden />
        <span>Compartido</span>
      </Link>
      <div className={`bottom-more ${UNDER_MORE[page] ? 'here' : ''}`}>
        <ActionMenu
          label="Más"
          chosen={UNDER_MORE[page]}
          icon={
            <>
              <FaEllipsisH aria-hidden />
              <span>Más</span>
            </>
          }
          items={[
            { label: 'Semana', onSelect: () => navigate('/reminders?view=semana') },
            {
              label: 'Plantillas',
              detail: 'Las tuyas y la de cada día',
              onSelect: () => navigate('/templates'),
            },
            ...(waiting.length + done.length + mine.length > 0
              ? [
                  {
                    label: waiting.length ? `Propuestas (${waiting.length})` : 'Propuestas',
                    detail: 'Cambios que te piden o que has pedido',
                    onSelect: () => navigate('/proposals'),
                  },
                ]
              : []),
            { label: 'Papelera', onSelect: () => navigate('/trash') },
            { label: 'Captura rápida', onSelect: () => navigate('/quick-capture') },
            { label: 'En este dispositivo', onSelect: () => navigate('/phone') },
            { label: 'Mi cuenta', onSelect: () => navigate('/settings') },
            { label: 'Cerrar sesión', onSelect: onLogout },
          ]}
        />
      </div>
    </nav>
  );
}
