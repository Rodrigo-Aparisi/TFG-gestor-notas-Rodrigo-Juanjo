import { act, renderHook, waitFor } from '@testing-library/react';
import { tasksService, type GroupTask } from '../../services/tasks';
import { useGroupTasks } from '../useGroupTasks';

vi.mock('../usePhone', () => ({ useBackOnline: () => undefined }));

const task = (text: string, line: number, version: number): GroupTask => ({
  groupNoteId: 'gn',
  line,
  version,
  text,
  due: null,
  title: 'Cena',
  group: { id: 'g', name: 'Casa' },
});

it('una lista que se vuelve a leer entre dos marcas no quita la segunda', async () => {
  const left = new Set(['Pan', 'Sal']);
  let version = 4;
  vi.spyOn(tasksService, 'mine').mockImplementation(async () =>
    [task('Pan', 2, version), task('Sal', 3, version)].filter(one => left.has(one.text))
  );
  const answers: Array<() => void> = [];
  vi.spyOn(tasksService, 'check').mockImplementation(
    ({ text, line }) =>
      new Promise(resolve =>
        answers.push(() => {
          left.delete(text);
          resolve({ version: ++version, line, current: true });
        })
      )
  );
  const { result } = renderHook(() => useGroupTasks());
  await waitFor(() => expect(result.current.tasks).toHaveLength(2));
  const [bread, salt] = result.current.tasks.map(({ key }) => key);

  act(() => result.current.toggle(bread!));
  await waitFor(() => expect(answers).toHaveLength(1));
  act(() => void document.dispatchEvent(new Event('visibilitychange')));
  act(() => result.current.toggle(salt!));
  await act(async () => answers[0]!());
  await waitFor(() => expect(answers).toHaveLength(2));
  await act(() => new Promise(resolve => setTimeout(resolve, 20)));
  await act(async () => answers[1]!());
  await act(() => new Promise(resolve => setTimeout(resolve, 20)));

  expect(result.current.tasks.map(({ text, done }) => [text, done])).toEqual([
    ['Pan', true],
    ['Sal', true],
  ]);
});
