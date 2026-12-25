import { Link } from 'react-router-dom';
import type { NoteText, Proposal } from '../../services/proposals';
import { noteTitle } from '../../utils/noteTitle';
import { atTime, dayOf, isDay, timeOf } from '../Reminders/reminderDates';
import { Drafts, useDraft } from './decisions';
import { ReviewFrame } from './ReviewFrame';
import { TextFields } from './TextFields';
import { whenText } from './proposalText';

interface Typed extends NoteText {
  day: string;
  time: string;
}

const isPast = (day: string, time: string) =>
  time ? atTime(day, time) <= new Date() : day < dayOf(new Date());

/** Un recordatorio: se pone como viene o con otro día, hora o texto. */
export function ReviewReminder({ proposal, drafts }: { proposal: Proposal; drafts: Drafts }) {
  const { dateTime, hasTime } = proposal.reminder!;
  const at = new Date(dateTime);
  const proposed: Typed = {
    title: proposal.title,
    content: proposal.content ?? '',
    day: dayOf(at),
    time: hasTime ? timeOf(at) : '',
  };
  const late = isPast(proposed.day, proposed.time);
  const [typed, setTyped] = useDraft<Typed | undefined>(drafts, proposal.id, () =>
    late ? proposed : undefined
  );
  const wrongDay = !!typed && (!isDay(typed.day) || isPast(typed.day, typed.time));
  return (
    <ReviewFrame
      proposal={proposal}
      title={proposal.title}
      accept="Ponerlo"
      body={
        !typed
          ? {}
          : wrongDay || !typed.title.trim()
            ? undefined
            : {
                title: typed.title,
                content: typed.content,
                dateTime: atTime(typed.day, typed.time || undefined).toISOString(),
                hasTime: !!typed.time,
              }
      }
    >
      {typed ? (
        <>
          <div className="proposal-when">
            <label className="proposal-field">
              Día
              <input
                type="date"
                value={typed.day}
                onChange={event => setTyped({ ...typed, day: event.target.value })}
              />
            </label>
            <label className="proposal-field">
              Hora, si la tiene
              <input
                type="time"
                value={typed.time}
                onChange={event => setTyped({ ...typed, time: event.target.value })}
              />
            </label>
          </div>
          <p className="proposal-hint" role="status">
            {wrongDay && (typed.day ? 'Esa fecha ya ha pasado: elige otra.' : 'Elige el día.')}
          </p>
          <TextFields
            text={typed}
            labels={['Título', 'Descripción']}
            rows={4}
            onChange={text => setTyped({ ...typed, ...text })}
          />
        </>
      ) : (
        <>
          <p className="proposal-row">
            <span>Cuándo</span>
            {whenText(proposal)}
          </p>
          {proposed.content && <div className="proposal-text">{proposed.content}</div>}
          <button type="button" className="btn" onClick={() => setTyped(proposed)}>
            Cambiar
          </button>
        </>
      )}
      {proposal.note && (
        <p className="proposal-row">
          <span>La nota de la que sale</span>
          <Link to={`/notes?note=${proposal.note.id}`}>{noteTitle(proposal.note)}</Link>
        </p>
      )}
    </ReviewFrame>
  );
}
