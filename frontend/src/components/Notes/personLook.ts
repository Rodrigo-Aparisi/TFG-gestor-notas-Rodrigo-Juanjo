import type { Person } from '../../services/people';
import { dayName, dayOf } from '../Reminders/reminderDates';

/** Cómo se lee en una nota a quien tiene una tarea: "@ana, mañana". */
export const personText = ({ name, due }: Person & { due: string | null }): string =>
  `@${name}${due ? `, ${dayName(due, dayOf(new Date())).toLowerCase()}` : ''}`;
export const personClass = ({ known }: Person): string => `note-person${known ? '' : ' unknown'}`;
