import { readFileSync } from 'fs';
import path from 'path';
import { MAX_TASKS, readTasks, type NoteTask } from '../tasks/read';

// Los mismos casos que lee la web: si uno de los dos lados cambia de idea, falla el otro.
const cases: { name: string; content: string; tasks: NoteTask[] }[] = JSON.parse(
  readFileSync(
    path.resolve(__dirname, '../../../frontend/src/utils/__tests__/taskMarks.json'),
    'utf8'
  )
);
const MARTA = '11111111-1111-4111-8111-aaaaaaaaaaaa';

describe('Tareas de una nota', () => {
  it.each(cases)('$name', ({ content, tasks }) => {
    expect(readTasks(content)).toEqual(tasks);
  });

  it('una nota vacía no tiene tareas', () => {
    expect(readTasks('')).toEqual([]);
    expect(readTasks(null)).toEqual([]);
  });

  it('se queda con las primeras y recorta los textos largos', () => {
    const line = `- [ ] ${'a'.repeat(900)} [[@${MARTA}]]`;
    const tasks = readTasks(
      Array(MAX_TASKS + 5)
        .fill(line)
        .join('\n')
    );
    expect(tasks).toHaveLength(MAX_TASKS);
    expect(tasks[0].text).toHaveLength(500);
  });
});
