import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import type { Mock } from 'vitest';
import { PNG, zip } from '../../import/__tests__/zips';
import type { NotePart } from '../../import/types';
import { imports } from '../../services/imports';
import { ConfirmHost } from '../ConfirmHost';
import { NotesImport } from '../NotesImport';

vi.mock('../../services/imports', () => ({
  imports: { list: vi.fn(), open: vi.fn(), notes: vi.fn(), image: vi.fn(), undo: vi.fn() },
}));
const fetchGroups = vi.fn();
vi.mock('../../contexts/FoldersContext', () => ({ useFolders: () => ({ fetchGroups }) }));

// El panel se carga aparte: con el equipo ocupado, la primera vez tarda más que la espera de la prueba.
beforeAll(() => import('../ImportPanel'));

const { list, open, notes, image, undo } = imports as unknown as Record<string, Mock>;
const past = {
  id: 'imp',
  source: 'keep',
  createdAt: '2026-12-25T10:00:00.000Z',
  folder: 'Google Keep, 25 dic',
  notes: 2,
};
const keepNote = (n: number, more: object = {}) =>
  JSON.stringify({
    title: `Nota ${n}`,
    textContent: 'texto',
    createdTimestampUsec: 1_600_000_000_000_000 + n,
    userEditedTimestampUsec: 1_600_000_000_000_000 + n,
    ...more,
  });
const takeout = () =>
  new File(
    [
      zip({
        'Takeout/Keep/1.json': keepNote(1, {
          labels: [{ name: 'Casa' }],
          attachments: [
            { filePath: 'foto.png', mimetype: 'image/png' },
            { filePath: 'voz.3gp', mimetype: 'audio/3gpp' },
          ],
        }),
        'Takeout/Keep/2.json': keepNote(2, { isArchived: true, labels: [{ name: 'Casa' }] }),
        'Takeout/Keep/3.json': keepNote(3, { isTrashed: true, title: 'Tirada' }),
        'Takeout/Keep/foto.png': PNG,
      }),
    ],
    'takeout.zip'
  );
const failure = (status: number, code: string) => ({
  isAxiosError: true,
  response: { status, data: { success: false, error: { code, message: code } } },
});

async function choose(file = takeout()) {
  render(
    <MemoryRouter>
      <NotesImport />
      <ConfirmHost />
    </MemoryRouter>
  );
  await userEvent.click(screen.getByRole('button', { name: 'Traer notas de otra aplicación' }));
  await screen.findByRole('button', { name: 'Elegir archivo' });
  await userEvent.upload(document.querySelector<HTMLInputElement>('input[type=file]')!, file);
}
const bring = (name: string) => screen.findByRole('button', { name });
const titles = () => notes.mock.calls.flatMap(([, parts]) => parts.map((p: NotePart) => p.title));

beforeEach(() => {
  fetchGroups.mockReset().mockResolvedValue(undefined);
  list.mockReset().mockResolvedValue([]);
  open.mockReset().mockResolvedValue({ id: 'imp', folderId: 7 });
  notes
    .mockReset()
    .mockImplementation(async (_id, parts: NotePart[]) =>
      parts.map(({ key }) => ({ key, id: key, state: 'new' }))
    );
  image.mockReset().mockResolvedValue('attached');
  undo.mockReset().mockResolvedValue({ trashed: 1, kept: 1 });
});

it('antes de guardar dice qué trae y qué se queda fuera, y no envía nada', async () => {
  await choose();
  await bring('Traer 2 notas');
  expect(screen.getByRole('status')).toHaveTextContent(
    'Google Keep: 2 notas, 1 imagen y 1 etiqueta.'
  );
  const out = within(screen.getByRole('group')).getAllByRole('listitem');
  expect(out.map(li => li.textContent)).toEqual([
    'voz.3gp, de «Nota 1»: los audios no se traen',
    'Tirada: estaba en la papelera',
  ]);
  expect(open).not.toHaveBeenCalled();
});

it('trae lo aceptado a una carpeta y enlaza con ella', async () => {
  await choose();
  await userEvent.click(await bring('Traer 2 notas'));
  expect(await screen.findByText('Listo: 2 notas y 1 imagen.')).toBeInTheDocument();
  expect(open.mock.calls[0][0]).toMatchObject({
    source: 'keep',
    folder: expect.stringMatching(/^Google Keep, \d+ [a-z]+$/),
  });
  expect(titles().sort()).toEqual(['Nota 1', 'Nota 2']);
  expect(screen.getByRole('link', { name: 'Ver las notas' })).toHaveAttribute(
    'href',
    '/notes?group=7'
  );
  expect(fetchGroups).toHaveBeenCalled();
  // Lo que se quedó fuera sigue a la vista al terminar.
  expect(screen.getByText(/voz\.3gp/)).toBeInTheDocument();
});

it('las de la papelera solo vienen si se piden', async () => {
  await choose();
  await userEvent.click(await screen.findByRole('checkbox', { name: /papelera/ }));
  await userEvent.click(await bring('Traer 3 notas'));
  await screen.findByText('Listo: 3 notas y 1 imagen.');
  expect(titles()).toContain('Tirada');
});

it('si se corta, lo dice y deja seguir', async () => {
  notes.mockRejectedValueOnce(failure(500, 'INTERNAL_ERROR'));
  await choose();
  await userEvent.click(await bring('Traer 2 notas'));
  expect(await screen.findByRole('alert')).toHaveTextContent('No se ha podido seguir.');
  await userEvent.click(await bring('Seguir'));
  expect(await screen.findByText('Listo: 2 notas y 1 imagen.')).toBeInTheDocument();
});

it('si se para con las notas ya dentro, al seguir cuentan como nuevas', async () => {
  image.mockRejectedValueOnce(failure(500, 'OTRO'));
  await choose();
  await userEvent.click(await bring('Traer 2 notas'));
  notes.mockImplementation(async (_id, parts: NotePart[]) =>
    parts.map(({ key }) => ({ key, id: key, state: 'mine' }))
  );
  await userEvent.click(await bring('Seguir'));
  expect(await screen.findByText('Listo: 2 notas y 1 imagen.')).toBeInTheDocument();
});

it('se puede parar y seguir', async () => {
  const signals: AbortSignal[] = [];
  notes.mockImplementation((_id, _parts, signal: AbortSignal) => {
    signals.push(signal);
    return new Promise((_, reject) =>
      signal.addEventListener('abort', () => reject(signal.reason))
    );
  });
  await choose();
  await userEvent.click(await bring('Traer 2 notas'));
  await userEvent.click(await bring('Parar'));
  await userEvent.click(await bring('Seguir'));
  await waitFor(() => expect(signals).toHaveLength(2));
  expect(signals.map(({ aborted }) => aborted)).toEqual([true, false]);
});

it('repetir el mismo archivo dice que ya estaban', async () => {
  notes.mockImplementation(async (_id, parts: NotePart[]) =>
    parts.map(({ key }, i) => ({ key, id: key, state: i ? 'exists' : 'mine' }))
  );
  await choose();
  await userEvent.click(await bring('Traer 2 notas'));
  expect(await screen.findByText(/No hay notas nuevas: ya las habías traído\./)).toBeVisible();
});

it('un archivo que no es de ninguna de las tres lo explica', async () => {
  await choose(new File(['hola'], 'hola.zip'));
  expect(await screen.findByRole('alert')).toHaveTextContent('No reconozco este archivo.');
  expect(screen.getByRole('button', { name: 'Elegir archivo' })).toBeEnabled();
});

it('deshacer pregunta antes y dice cuántas se quedan', async () => {
  list.mockResolvedValueOnce([past]);
  render(
    <MemoryRouter>
      <NotesImport />
      <ConfirmHost />
    </MemoryRouter>
  );
  await userEvent.click(screen.getByRole('button', { name: 'Traer notas de otra aplicación' }));
  await userEvent.click(await bring('Deshacer'));
  expect(undo).not.toHaveBeenCalled();
  const dialog = await screen.findByRole('dialog');
  await userEvent.click(within(dialog).getByRole('button', { name: 'Mover a la papelera' }));
  expect(
    await screen.findByText(/1 nota está en la papelera\. 1 nota se queda porque ha cambiado/)
  ).toBeInTheDocument();
  expect(undo).toHaveBeenCalledWith('imp');
});
