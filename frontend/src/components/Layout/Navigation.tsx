import { useState } from 'react';
import { FaCalendarDay, FaPlus } from 'react-icons/fa';
import { useLocation, useNavigate } from 'react-router-dom';
import { useLogout } from '../../hooks/useLogout';
import { NEW_REMINDER } from '../../hooks/useOpenReminder';
import { asksForWeek } from '../../hooks/useRemindersView';
import { useStartNote } from '../../hooks/useStartNote';
import { newNoteId } from '../../services/draftStore';
import { plainDay } from '../../utils/templates';
import { dayOf } from '../Reminders/reminderDates';
import { StartSheet } from '../Templates/StartSheet';
import { BottomBar } from './BottomBar';
import { Sidebar } from './Sidebar';
import '../../styles/navigation.css';

export interface BarProps {
  page: string;
  /** Los recordatorios, abiertos por "Semana". */
  week: boolean;
  onNewNote: () => void;
  /** Al mantener pulsado el botón de nota nueva: con qué empezarla. */
  onHoldNew: () => void;
}

/**
 * La navegación con sesión iniciada. Las dos barras están siempre en la página y el CSS enseña la
 * que toca: girar el móvil no cierra nada.
 */
export default function Navigation() {
  const location = useLocation();
  const navigate = useNavigate();
  const logout = useLogout();
  const start = useStartNote();
  const [choosing, setChoosing] = useState(false);

  // La nota nueva se abre en las notas; si ya estás en una carpeta, dentro de ella.
  const newNote = () => {
    const inNotes = location.pathname === '/notes';
    const params = new URLSearchParams(inNotes ? location.search : '');
    const replacing = params.has('note');
    params.set('note', newNoteId());
    navigate(
      { pathname: '/notes', search: `?${params.toString()}` },
      replacing
        ? { replace: true, state: location.state as unknown }
        : { state: { openedNote: true } }
    );
  };

  const newReminder = () => {
    const params = new URLSearchParams(location.search);
    params.set('reminder', NEW_REMINDER);
    navigate(
      { pathname: '/reminders', search: `?${params.toString()}` },
      // Desde otra página, la entrada anterior no es Recordatorios: lo arregla useOpenReminder.
      location.pathname === '/reminders' ? { state: { openedReminder: true } } : undefined
    );
  };

  const bar: BarProps = {
    // El recordatorio que abre un aviso está dentro de Recordatorios.
    page: location.pathname.startsWith('/reminder/')
      ? '/reminders'
      : location.pathname.replace(/^(\/templates)\/.*/, '$1'),
    week: location.pathname === '/reminders' && asksForWeek(location.search),
    onNewNote: newNote,
    onHoldNew: () => setChoosing(true),
  };
  return (
    <>
      <Sidebar {...bar} />
      <BottomBar {...bar} onNewReminder={newReminder} onLogout={() => void logout()} />
      {choosing && (
        <StartSheet
          title="Empezar con"
          extras={[
            {
              key: 'empty',
              label: 'Nota vacía',
              icon: <FaPlus aria-hidden />,
              onPick: () => {
                setChoosing(false);
                newNote();
              },
            },
            {
              key: 'today',
              label: 'Hoy',
              detail: `La nota del ${plainDay(dayOf(new Date()))}`,
              icon: <FaCalendarDay aria-hidden />,
              onPick: () => {
                setChoosing(false);
                navigate('/day');
              },
            },
          ]}
          onStart={(template, answers) => {
            setChoosing(false);
            start(template, answers);
          }}
          onClose={() => setChoosing(false)}
        />
      )}
    </>
  );
}
