/**
 * Una tarea con responsable es una casilla con la marca de una persona: `- [ ] Pan [[@id|2027-01-02]]`,
 * con el día si lo tiene. La web lee la misma marca en `frontend/src/utils/noteMarkdown.ts`.
 */
export interface NoteTask {
  /** Posición de la línea en el texto, desde 0. */
  line: number;
  userId: string;
  due: string | null;
  done: boolean;
  text: string;
}

export const MAX_TASKS = 200;
export const MAX_TEXT = 500;
const TASK = /^[ \t]*[-*+•][ \t]+\[([ xX])\](?:[ \t]+|$)/;
const PERSON =
  /\[\[@([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})(?:\|([12]\d{3}-\d{2}-\d{2}))?\]\]/gi;

/** Un día que no existe, como el 31 de febrero, cuenta como si no hubiera fecha. */
function realDay(day: string | undefined): string | null {
  if (!day) {
    return null;
  }
  const date = new Date(`${day}T00:00:00Z`);
  return !isNaN(+date) && date.toISOString().startsWith(day) ? day : null;
}

/** El texto con lo que diga `name` en el sitio de cada persona. */
export const namePeople = (
  text: string,
  name: (id: string, due: string | null) => string
): string =>
  text.includes('[[@')
    ? text.replace(PERSON, (_, id: string, day?: string) => name(id.toLowerCase(), realDay(day)))
    : text;

/** Las tareas con responsable de una nota. Si una casilla nombra a varias personas, cuenta la primera. */
export function readTasks(content: string | null): NoteTask[] {
  const tasks: NoteTask[] = [];
  if (!content?.includes('[[@')) {
    return tasks;
  }
  const lines = content.split('\n');
  for (let line = 0; line < lines.length && tasks.length < MAX_TASKS; line++) {
    const box = TASK.exec(lines[line]);
    if (!box) {
      continue;
    }
    const body = lines[line].slice(box[0].length);
    const [person] = body.matchAll(PERSON);
    if (!person) {
      continue;
    }
    tasks.push({
      line,
      userId: person[1].toLowerCase(),
      due: realDay(person[2]),
      done: box[1] !== ' ',
      text: namePeople(body, () => ' ')
        .replace(/[ \t]+/g, ' ')
        .trim()
        .slice(0, MAX_TEXT)
        // Medio emoji no se puede guardar: al leerlo, la tarea ya no sería la misma.
        .replace(/[\uD800-\uDBFF]$/, ''),
    });
  }
  return tasks;
}
