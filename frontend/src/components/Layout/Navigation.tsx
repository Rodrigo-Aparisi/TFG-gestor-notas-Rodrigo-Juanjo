import { useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useLogout } from '../../hooks/useLogout';
import { newNoteId } from '../../services/draftStore';
import WeekViewPopup from '../Reminders/WeekViewPopup';
import { BottomBar } from './BottomBar';
import { Sidebar } from './Sidebar';
import '../../styles/navigation.css';

export interface BarProps {
  page: string;
  weekOpen: boolean;
  onNewNote: () => void;
  onWeek: () => void;
}

/**
 * La navegación con sesión iniciada. Las dos barras están siempre en la página y el CSS enseña la
 * que toca: girar el móvil no cierra nada.
 */
export default function Navigation() {
  const location = useLocation();
  const navigate = useNavigate();
  const logout = useLogout();
  const [weekOpen, setWeekOpen] = useState(false);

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

  const bar: BarProps = {
    page: location.pathname,
    weekOpen,
    onNewNote: newNote,
    onWeek: () => setWeekOpen(true),
  };
  return (
    <>
      <Sidebar {...bar} />
      <BottomBar {...bar} onLogout={() => void logout()} />
      {weekOpen && <WeekViewPopup onClose={() => setWeekOpen(false)} />}
    </>
  );
}
