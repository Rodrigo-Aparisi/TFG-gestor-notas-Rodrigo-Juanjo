import api from './api';

/** Una casilla de una nota de grupo que le toca a quien mira. */
export interface GroupTask {
  groupNoteId: string;
  /** La versión de la nota en la que está en esa línea. */
  version: number;
  line: number;
  text: string;
  /** AAAA-MM-DD, o sin día. */
  due: string | null;
  title: string | null;
  group: { id: string; name: string };
}

export const tasksService = {
  /** Las que quedan por hacer. */
  mine: async (): Promise<GroupTask[]> =>
    (await api.get<{ tasks: GroupTask[] }>('/tasks')).data.tasks,

  /** La marca o la desmarca en su nota. */
  check: async (
    { groupNoteId, version, line, text, due }: GroupTask,
    done: boolean
  ): Promise<{ version: number; line: number }> =>
    (
      await api.post<{ version: number; line: number }>('/tasks/check', {
        groupNoteId,
        version,
        line,
        text,
        due,
        done,
      })
    ).data,
};
