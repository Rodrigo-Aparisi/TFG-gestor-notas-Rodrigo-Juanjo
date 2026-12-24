import React, { useCallback, useEffect, useRef, useState } from 'react';
import { FaArrowLeft } from 'react-icons/fa';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { OfflineStrip } from '../components/Phone/OfflineStrip';
import { OtherMoment } from '../components/Reminders/OtherMoment';
import {
  addDays,
  atTime,
  dayName,
  dayOf,
  dueOf,
  isPending,
} from '../components/Reminders/reminderDates';
import { useFolders } from '../contexts/FoldersContext';
import { whenText } from '../hooks/useInbox';
import { useNow } from '../hooks/useNow';
import { useBackOnline, useOffline } from '../hooks/usePhone';
import { useReminderActions, useReminderChanges } from '../hooks/useReminderActions';
import { calendarService } from '../services/api';
import { push } from '../services/push';
import { isSessionClosedError } from '../services/tokenStore';
import type { Reminder } from '../types';
import { getErrorStatus, getFriendlyErrorMessage } from '../utils/errorMessages';
import '../styles/phone.css';
import '../styles/reminderPage.css';

const MINUTE = 60_000;

/** El recordatorio de la dirección: undefined mientras llega, null si ya no existe. */
function useReminder(id: string) {
  const [reminder, setReminder] = useState<Reminder | null>();
  const [error, setError] = useState('');
  // Solo cuenta la última petición: una respuesta lenta no pisa lo que se acaba de cambiar.
  const latest = useRef(0);
  const skip = useCallback(() => void latest.current++, []);

  const load = useCallback(async () => {
    const mine = ++latest.current;
    try {
      const found = await calendarService.getReminder(id);
      if (mine !== latest.current) return;
      setReminder(found);
      setError('');
    } catch (failure) {
      if (mine !== latest.current || isSessionClosedError(failure)) return;
      // 400: lo que hay en la dirección no es un recordatorio.
      if ([400, 404].includes(getErrorStatus(failure) ?? 0)) {
        setReminder(null);
        setError('');
      } else setError(getFriendlyErrorMessage(failure, 'No se pudo cargar el recordatorio'));
    }
  }, [id]);

  useEffect(() => {
    setReminder(undefined);
    setError('');
    void load();
    const seen = () => {
      if (!document.hidden) void load();
    };
    const stop = push.onReminders(() => void load());
    document.addEventListener('visibilitychange', seen);
    return () => {
      skip();
      stop();
      document.removeEventListener('visibilitychange', seen);
    };
  }, [load, skip]);
  useBackOnline(() => void load());
  useReminderChanges(
    useCallback(
      change => {
        if (change.reminder?.id === id) {
          skip();
          setReminder(change.reminder);
        } else if (change.removedId === id) {
          skip();
          setReminder(null);
        }
      },
      [id, skip]
    )
  );
  return { reminder, error, load };
}

/** Un recordatorio y lo que se hace con él al sonar. Es lo que abre su aviso en el teléfono. */
const ReminderPage: React.FC = () => {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const now = useNow();
  const offline = useOffline();
  const { groups } = useFolders();
  const { reminder, error, load } = useReminder(id);
  const { busy, toggle, snooze } = useReminderActions(load);

  const back = (
    <Link className="reminder-page-back" to="/reminders">
      <FaArrowLeft aria-hidden="true" /> Volver
    </Link>
  );
  if (!reminder)
    return (
      <div className="phone-page reminder-page">
        {back}
        <h1>Recordatorio</h1>
        <OfflineStrip detail="El recordatorio se abre cuando vuelva." />
        {reminder === null ? (
          <p>Ese recordatorio ya no existe. Puede que lo borraras en otro sitio.</p>
        ) : error ? (
          <div role="alert">
            <p>{error}</p>
            <button type="button" className="phone-wide" onClick={() => void load()}>
              Reintentar
            </button>
          </div>
        ) : (
          <p role="status">Cargando el recordatorio...</p>
        )}
      </div>
    );

  const due = dueOf(reminder);
  const today = dayOf(now);
  const when = due.hasTime
    ? whenText(due.dateTime, now)
    : `${dayName(dayOf(due.dateTime), today)}, todo el día`;
  const folder = groups.find(group => group.id === String(reminder.folderId))?.name;
  const pending = isPending(reminder);
  const stopped = offline || busy.has(reminder.id);
  // Si falla, se queda aquí: el mensaje ya lo ha enseñado la acción.
  const leave = async (work: Promise<boolean>) => {
    if (await work) navigate('/reminders');
  };
  const tonight = atTime(today, '21:00');
  const choices: [string, () => Date][] = [
    ['En 10 minutos', () => new Date(Date.now() + 10 * MINUTE)],
    ['En 1 hora', () => new Date(Date.now() + 60 * MINUTE)],
    ...(tonight > now ? ([['Hoy, 21:00', () => tonight]] as [string, () => Date][]) : []),
    ['Mañana, 9:00', () => atTime(addDays(today, 1), '09:00')],
  ];

  return (
    <div className="phone-page reminder-page">
      {back}
      <h1>Recordatorio</h1>
      <OfflineStrip detail="Podrás cambiarlo cuando vuelva." />
      <section className="phone-group reminder-page-what">
        <h2>{reminder.title}</h2>
        <p>{[when, folder].filter(Boolean).join(' · ')}</p>
        {!pending && <p>{reminder.statusId === 2 ? 'Ya está hecho.' : 'Está cancelado.'}</p>}
      </section>
      <button
        type="button"
        className={`phone-wide ${pending ? 'btn-primary' : ''}`}
        disabled={stopped}
        onClick={() => void (pending ? leave(toggle(reminder)) : toggle(reminder))}
      >
        {pending ? 'Hecho' : 'Volver a ponerlo pendiente'}
      </button>
      {pending && (
        <section aria-labelledby="reminder-later">
          <h3 id="reminder-later">Recordármelo más tarde</h3>
          <div className="reminder-page-later">
            {choices.map(([text, until]) => (
              <button
                key={text}
                type="button"
                disabled={stopped}
                onClick={() => void leave(snooze(reminder, until()))}
              >
                {text}
              </button>
            ))}
          </div>
          <OtherMoment
            submit="Recordármelo entonces"
            disabled={stopped}
            onPick={date => void leave(snooze(reminder, date))}
          />
        </section>
      )}
      <Link className="reminder-page-edit" to={`/reminders?reminder=${reminder.id}`}>
        Cambiar el recordatorio
      </Link>
    </div>
  );
};

export default ReminderPage;
