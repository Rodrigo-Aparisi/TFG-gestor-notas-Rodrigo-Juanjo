import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { FaCalendarWeek, FaListUl, FaSearch, FaTimes } from 'react-icons/fa';
import { useLocation } from 'react-router-dom';
import { Month } from '../components/Reminders/Month';
import { plain } from '../components/Reminders/plain';
import { EMPTY_DRAFT, QuickAdd } from '../components/Reminders/QuickAdd';
import {
  addDays,
  dayOf,
  isDay,
  isPending,
  nextTimes,
  weekStart,
} from '../components/Reminders/reminderDates';
import { ReminderEditor } from '../components/Reminders/ReminderEditor';
import type { ReminderDraft } from '../components/Reminders/reminderForm';
import type { RowActions } from '../components/Reminders/ReminderRow';
import { RemindersList } from '../components/Reminders/RemindersList';
import { RemindersWeek, WeekNav } from '../components/Reminders/RemindersWeek';
import { useFolders } from '../contexts/FoldersContext';
import { useKeepFocus } from '../hooks/useKeepFocus';
import { useNow } from '../hooks/useNow';
import { NEW_REMINDER, useOpenReminder } from '../hooks/useOpenReminder';
import { useReminders } from '../hooks/useReminders';
import { useRemindersView } from '../hooks/useRemindersView';
import { useWide } from '../hooks/useWide';
import { isSessionClosedError } from '../services/tokenStore';
import type { Reminder, ReminderInput } from '../types';
import { getFriendlyErrorMessage } from '../utils/errorMessages';
import { noteTitle } from '../utils/noteTitle';
import '../styles/reminders.css';

const contains = (reminder: Reminder, query: string) =>
  plain(
    [
      reminder.title,
      reminder.description,
      ...reminder.steps.map(step => step.text),
      reminder.note && !reminder.note.isDeleted && noteTitle(reminder.note),
    ]
      .filter(Boolean)
      .join('\n')
  ).includes(query);

export default function Reminders() {
  const now = useNow();
  const today = dayOf(now);
  const wide = useWide();
  const location = useLocation();
  const [view, chooseView] = useRemindersView();
  const [asked] = useState(() => {
    const date = new URLSearchParams(location.search).get('date');
    return isDay(date) ? date : null;
  });
  // En la lista, null es "todos"; en la semana, "hoy".
  const [day, setDay] = useState(asked);
  const [weekDay, setWeekDay] = useState(asked);
  const [search, setSearch] = useState('');
  const query = plain(search.trim());
  const lookedAt = weekDay ?? today;
  const range =
    view === 'week'
      ? { from: weekStart(lookedAt), to: addDays(weekStart(lookedAt), 6) }
      : day
        ? { from: day, to: day }
        : {};

  const data = useReminders({ ...range, search, today });
  const { reminders, byId, loaded, busy, toggle, toggleStep, create, save, remove, refresh } = data;
  const { groups } = useFolders();
  const folders = useMemo(() => new Map(groups.map(group => [group.id, group])), [groups]);

  const opened = useOpenReminder();
  const [quick, setQuick] = useState(EMPTY_DRAFT);
  const [draft, setDraft] = useState<{ fields: ReminderDraft; quick: boolean } | null>(null);
  const isNew = opened.id === NEW_REMINDER;
  useEffect(() => {
    if (opened.id === null) setDraft(null);
  }, [opened.id]);
  const openNew = (fields: ReminderDraft, fromQuick = false) => {
    setDraft({ fields, quick: fromQuick });
    opened.open(NEW_REMINDER);
  };
  const addDay = day && day > today ? day : today;

  // El abierto sigue en pantalla aunque salga de la lista (al borrarlo, o al cambiar de semana).
  const shown = useRef<Reminder | null>(null);
  const current = opened.id === null || isNew ? null : byId.get(opened.id);
  if (current) shown.current = current;
  else if (shown.current?.id !== opened.id) shown.current = null;
  const open = shown.current;
  const { leave, dirty, id: openId } = opened;
  const missing = loaded && openId !== NEW_REMINDER && !open ? openId : null;
  useEffect(() => {
    if (missing === null) return;
    // No está en ninguna lista: puede estar completado, o lejos de lo que se mira.
    let active = true;
    refresh(missing).then(
      exists => {
        if (active && !exists) leave();
      },
      (error: unknown) => {
        if (!active || isSessionClosedError(error)) return;
        toast.error(getFriendlyErrorMessage(error, 'No se pudo abrir el recordatorio'));
        leave();
      }
    );
    return () => {
      active = false;
    };
  }, [missing, refresh, leave]);
  const onDirty = useCallback(
    (changed: boolean) => {
      dirty.current = changed;
    },
    [dirty]
  );

  const root = useRef<HTMLDivElement>(null);
  useKeepFocus(root, '.reminder-check');
  const searchInput = useRef<HTMLInputElement>(null);
  const clearSearch = () => {
    setSearch('');
    searchInput.current?.focus();
  };
  const marked = useCallback(
    (from: string, to: string) => {
      const days = new Set<string>();
      for (const reminder of reminders.filter(isPending)) {
        const own = dayOf(reminder.dateTime);
        if (own >= from && own <= to) days.add(own);
        nextTimes(reminder, from, to).forEach(next => days.add(next));
      }
      return days;
    },
    [reminders]
  );
  const found = useMemo(
    () => (query ? reminders.filter(reminder => contains(reminder, query)) : reminders),
    [reminders, query]
  );
  const actions: RowActions = {
    now,
    busy,
    folders,
    onToggle: reminder => void toggle(reminder),
    onToggleStep: (reminder, stepId, done) => void toggleStep(reminder, stepId, done),
    onOpen: opened.open,
  };
  const choose = (next: typeof view) => {
    if (next === view) return;
    if (next === 'week' && day) setWeekDay(day);
    if (next === 'list') setDay(null);
    chooseView(next);
  };

  return (
    <div ref={root} className={`reminders-page ${view}`}>
      <header className="reminders-head">
        <h1>Recordatorios</h1>
        <div className="view-switch" role="group" aria-label="Cómo verlos">
          <button type="button" aria-pressed={view === 'list'} onClick={() => choose('list')}>
            <FaListUl aria-hidden /> Lista
          </button>
          <button type="button" aria-pressed={view === 'week'} onClick={() => choose('week')}>
            <FaCalendarWeek aria-hidden /> Semana
          </button>
        </div>
        <div className="reminder-search">
          <FaSearch aria-hidden />
          <input
            ref={searchInput}
            type="text"
            enterKeyHint="search"
            placeholder="Buscar..."
            aria-label="Buscar en recordatorios"
            value={search}
            onChange={event => setSearch(event.target.value)}
            onKeyDown={event => {
              if (event.key !== 'Escape' || !search) return;
              event.preventDefault();
              clearSearch();
            }}
          />
          {search && (
            <button
              type="button"
              className="round-button"
              aria-label="Limpiar búsqueda"
              onClick={clearSearch}
            >
              <FaTimes aria-hidden />
            </button>
          )}
        </div>
        {view === 'week' && !query && (
          <WeekNav day={lookedAt} today={today} onSelect={setWeekDay} />
        )}
      </header>

      {data.loadError && (
        <div role="alert" className="reminders-error">
          <p>{data.loadError}</p>
          <button
            type="button"
            aria-label="Reintentar recordatorios"
            disabled={data.loading}
            onClick={() => void data.reload()}
          >
            Reintentar
          </button>
        </div>
      )}
      {!loaded ? (
        !data.loadError && (
          <p role="status" aria-label="Carga de recordatorios" className="empty-reminders">
            Cargando recordatorios...
          </p>
        )
      ) : view === 'week' && !query ? (
        <RemindersWeek
          reminders={reminders}
          day={lookedAt}
          wide={wide}
          onSelect={setWeekDay}
          onAdd={date => openNew({ day: date })}
          actions={actions}
        />
      ) : (
        <div className="reminders-columns">
          <div className="reminders-main">
            {view === 'list' && (
              <QuickAdd
                draft={quick}
                day={addDay}
                today={today}
                wide={wide}
                onChange={setQuick}
                onSave={create}
                onMore={() =>
                  openNew({ title: quick.title.trim(), day: quick.day ?? addDay }, true)
                }
              />
            )}
            <RemindersList
              data={data}
              reminders={found}
              searching={!!query}
              day={view === 'list' ? day : null}
              onClearDay={() => setDay(null)}
              actions={actions}
            />
          </div>
          {wide && view === 'list' && (
            <aside aria-label="Calendario">
              <Month
                selected={day}
                today={today}
                marked={marked}
                onSelect={next => setDay(next === day ? null : next)}
              />
            </aside>
          )}
        </div>
      )}

      {isNew && (
        <ReminderEditor
          key={NEW_REMINDER}
          reminder={null}
          draft={draft?.fields ?? { day: addDay }}
          now={now}
          onDirty={onDirty}
          onClose={() => void opened.close()}
          onSave={async inputFor => {
            await create(inputFor() as ReminderInput);
            if (draft?.quick) setQuick(EMPTY_DRAFT);
            toast.success('Recordatorio creado');
            leave();
          }}
        />
      )}
      {open && (
        <ReminderEditor
          key={open.id}
          reminder={open}
          draft={{ day: today }}
          now={now}
          onDirty={onDirty}
          onClose={() => void opened.close()}
          onSave={async inputFor => {
            await save(open, inputFor);
            toast.success('Recordatorio guardado');
            leave();
          }}
          onDelete={async scope => {
            await remove(open, scope);
            leave();
          }}
          onToggle={async inputFor => {
            const saved = inputFor ? await save(open, inputFor) : open;
            leave();
            void toggle(saved);
          }}
        />
      )}
    </div>
  );
}
