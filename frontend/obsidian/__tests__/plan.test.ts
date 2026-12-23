import { describe, expect, it } from 'vitest';
import { decide, Folder, Known, Remote } from '../plan';

const known: Known = { title: 'Lista', content: 'pan', folder: 1 };
const file = (change: { title?: string; content?: string; folder?: Folder } = {}) => ({
  ...known,
  ...change,
});
const here = (change: { title?: string; content?: string; folderIds?: number[] } = {}): Remote => {
  const { folderIds = [1], ...text } = change;
  const note = { title: 'Lista', content: 'pan', ...text };
  return { is: 'here', edited: Object.keys(text).length > 0, note, folderIds };
};
const kept = {
  do: 'keep',
  note: { title: 'Lista', content: 'pan' },
  folder: 1,
  send: {},
  conflict: false,
  titleFromOlympus: false,
  movedInOlympus: false,
};

describe('qué hacer con cada nota', () => {
  it.each([
    ['sin archivo y en la papelera: se olvida', undefined, { is: 'gone' }, 'forget'],
    ['sin archivo y fuera de la llave: se olvida', undefined, { is: 'unseen' }, 'forget'],
    ['archivo borrado: a la papelera de Olympus', undefined, here(), 'trash-note'],
    ['borrado aquí y editado allí: vuelve', undefined, here({ content: 'té' }), 'restore-file'],
    ['fuera de la llave: no se toca', file({ content: 'té' }), { is: 'unseen' }, 'leave'],
    ['borrada allí: a la papelera de la bóveda', file(), { is: 'gone' }, 'trash-file'],
    [
      'borrada allí y editada aquí: nota nueva',
      file({ content: 'té' }),
      { is: 'gone' },
      'new-note',
    ],
    ['borrada allí y movida aquí: papelera', file({ folder: 2 }), { is: 'gone' }, 'trash-file'],
  ] as const)('%s', (_, mine, remote, verdict) => {
    expect(decide(known, mine, remote as Remote)).toEqual({ do: verdict });
  });

  it.each([
    ['nada cambia', file(), here(), {}],
    [
      'texto cambiado aquí',
      file({ content: 'té' }),
      here(),
      { note: { title: 'Lista', content: 'té' }, send: { content: 'té' } },
    ],
    [
      'texto cambiado allí',
      file(),
      here({ content: 'té' }),
      { note: { title: 'Lista', content: 'té' } },
    ],
    [
      'título aquí y texto allí: se juntan',
      file({ title: 'Compra' }),
      here({ content: 'té' }),
      { note: { title: 'Compra', content: 'té' }, send: { title: 'Compra' } },
    ],
    [
      'el mismo cambio en los dos: no es conflicto',
      file({ content: 'té' }),
      here({ content: 'té' }),
      { note: { title: 'Lista', content: 'té' } },
    ],
    [
      'textos distintos: gana Olympus entero',
      file({ title: 'Compra', content: 'té' }),
      here({ content: 'sal' }),
      { note: { title: 'Lista', content: 'sal' }, conflict: true, titleFromOlympus: true },
    ],
    ['movida aquí', file({ folder: 2 }), here(), { folder: 2, send: { move: true } }],
    [
      'movida aquí a una carpeta nueva',
      file({ folder: 'Casa' }),
      here(),
      {
        folder: 'Casa',
        send: { move: true },
      },
    ],
    ['movida allí', file(), here({ folderIds: [3] }), { folder: 3, movedInOlympus: true }],
    [
      'sacada allí de su carpeta',
      file(),
      here({ folderIds: [] }),
      {
        folder: null,
        movedInOlympus: true,
      },
    ],
    [
      'movida a sitios distintos: gana Olympus',
      file({ folder: 2 }),
      here({ folderIds: [3] }),
      {
        folder: 3,
        movedInOlympus: true,
      },
    ],
    [
      'movida al mismo sitio',
      file({ folder: 3 }),
      here({ folderIds: [2, 3] }),
      {
        folder: 3,
        movedInOlympus: true,
      },
    ],
    ['otra carpeta más allí: no se mueve', file(), here({ folderIds: [1, 2] }), {}],
  ])('%s', (_, mine, remote, change) => {
    expect(decide(known, mine, remote)).toEqual({ ...kept, ...change });
  });
});
