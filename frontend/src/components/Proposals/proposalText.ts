import type { Proposal } from '../../services/proposals';
import { ChangeLine, placeChange } from '../../utils/changeLines';
import { dayTitle, noteExcerpt, noteTitle } from '../../utils/noteTitle';
import { dayOf, timeOf } from '../Reminders/reminderDates';

export const KIND = {
  change: 'Cambio en una nota',
  note: 'Nota nueva',
  reminder: 'Recordatorio',
} as const;

export function whenText({ reminder }: Proposal): string {
  if (!reminder) return '';
  const at = new Date(reminder.dateTime);
  const day = dayTitle(dayOf(at));
  return reminder.hasTime ? `${day}, a las ${timeOf(at)}` : `${day}, todo el día`;
}

/** Cómo se llama lo propuesto. Un cambio, como la nota que cambia. */
export const proposalName = ({ kind, title, content, note, base }: Proposal): string =>
  kind === 'change'
    ? noteTitle({ title: note?.title ?? base?.title, content: note?.content ?? base?.content })
    : noteTitle({ title, content });

const count = (lines: ChangeLine[], which: ChangeLine['kind']) =>
  lines
    .filter(({ kind }) => kind === which)
    .reduce((total, { rows }) => total + (rows.filter(row => row.trim()).length || 1), 0);

/** Una línea que dice qué trae, para la lista. */
export function proposalSummary(proposal: Proposal): string {
  const { kind, title, content, base, note } = proposal;
  if (kind === 'reminder') return whenText(proposal);
  if (kind === 'note' || !base)
    return noteExcerpt({ title, content }).replace(/^\s*[-*] \[[ x]\] /gim, '');
  const lines = placeChange(base.content, content ?? '', note?.content ?? base.content, base.read);
  if (!lines) return 'Cambia casi todo el texto';
  const [come, go] = [count(lines, 'in'), count(lines, 'out')];
  const parts = [
    come && `${come === 1 ? 'entra' : 'entran'} ${come} ${come === 1 ? 'línea' : 'líneas'}`,
    go && `${go === 1 ? 'sale' : 'salen'} ${go}${come ? '' : go === 1 ? ' línea' : ' líneas'}`,
    title !== base.title && title !== note?.title && 'cambia el título',
  ].filter(Boolean);
  const text = parts.join(', ') || 'la nota ya está así';
  return text[0].toUpperCase() + text.slice(1);
}
