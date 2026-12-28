import 'fake-indexeddb/auto';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { toast, Toaster } from 'react-hot-toast';
import { Link, MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { noteText, noteValue, writeNote } from '../../__tests__/noteText';
import { FoldersProvider } from '../../contexts/FoldersContext';
import { TemplatesProvider } from '../../contexts/TemplatesContext';
import { draftStore } from '../../services/draftStore';
import '../../services/offline/events';
import { destroyDb } from '../../services/offline/db';
import { phone } from '../../services/offline/phone';
import { closeSession } from '../../services/sessionLifecycle';
import { tokenStore } from '../../services/tokenStore';
import { diaryNoteId } from '../../utils/diary';
import { DIARY_TEXT } from '../../utils/templates';
import Day from '../Day';
import Notes from '../Notes';
import { api } from './fakeApi';

vi.mock('../../contexts/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'ana' }, logout: vi.fn() }),
}));

vi.mock('axios', async () => {
  const actual = await vi.importActual<typeof import('axios')>('axios');
  actual.default.defaults.adapter = async config => (await import('./fakeApi')).adapter(config);
  return actual;
});

const TODAY = '2026-12-24';
const START = DIARY_TEXT.content;
const slow = { timeout: 4000 };

const Where = () => <output data-testid="where">{useLocation().pathname}</output>;
const where = () => screen.getByTestId('where').textContent;
const wrote = (day: string, content: string, id = `d-${day}`) =>
  Object.assign(api.server.put(id, day, content), { diary_day: day });
const stored = (day = TODAY) =>
  Array.from(api.server.rows.values()).filter(row => row.diary_day === day && !row.is_deleted);
const start = async (mode: 'on' | 'off') => {
  localStorage.setItem('olympus.phone.ana', mode);
  phone.activate('ana');
  await phone.ready();
  await waitFor(() => expect(phone.state().sync?.state.running ?? false).toBe(false));
};
const show = async (at = '/day') => {
  const view = render(
    <MemoryRouter initialEntries={[at]}>
      <TemplatesProvider account="ana">
        <FoldersProvider account="ana">
          <Routes>
            <Route path="/notes" element={<Notes />} />
            <Route path="/day/:day?" element={<Day />} />
            <Route path="*" element={null} />
          </Routes>
          <Link to="/otra">Otra página</Link>
          <Where />
        </FoldersProvider>
      </TemplatesProvider>
      <Toaster />
    </MemoryRouter>
  );
  await act(async () => void (await phone.ready()));
  return view;
};
const written = async () => {
  await screen.findByLabelText('Contenido de la nota');
  return noteValue();
};
const title = () => screen.getByRole('heading', { level: 1 });
const jot = (text: string) => {
  fireEvent.change(screen.getByLabelText('Apuntar algo'), { target: { value: text } });
  fireEvent.click(screen.getByRole('button', { name: 'Apuntar' }));
};

beforeEach(() => {
  // Solo la fecha: los temporizadores siguen siendo los de verdad.
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-24T08:05:00Z') });
  toast.remove();
  localStorage.clear();
  closeSession();
  draftStore.clear();
  draftStore.activate('ana');
  tokenStore.set('token');
  api.reset();
});
afterEach(async () => {
  await act(async () => {
    closeSession();
    await phone.logout();
  });
  await new Promise(resolve => setTimeout(resolve, 20));
  await destroyDb('ana');
  vi.useRealTimers();
});

describe.each(['on', 'off'] as const)('la nota del día, con la copia del teléfono en %s', mode => {
  it('mirarla no la crea', async () => {
    await start(mode);
    await show();
    expect(await written()).toBe(START);
    expect(title()).toHaveTextContent('Jueves 24 de diciembreHoy · Ver calendario');
    expect(screen.getByText('Se crea cuando escribas')).toBeInTheDocument();
    fireEvent.click(screen.getByText('Otra página'));
    await new Promise(resolve => setTimeout(resolve, 50));
    expect(stored()).toHaveLength(0);
  });

  it('apuntar añade una línea con su hora y se guarda en el diario', async () => {
    await start(mode);
    await show();
    await written();
    jot('  Llamó el fontanero ');
    expect(noteValue()).toContain('- 9:05 Llamó el fontanero');
    expect(screen.getByLabelText('Apuntar algo')).toHaveValue('');
    expect(screen.queryByText('Se crea cuando escribas')).toBeNull();
    await waitFor(() => expect(stored()).toHaveLength(1), slow);
    expect(stored()[0]).toMatchObject({
      id: await diaryNoteId('ana', TODAY),
      title: TODAY,
      content: noteValue(),
    });
    expect(noteValue()).toContain('## Hoy');
    jot('Otra cosa');
    await waitFor(() => expect(stored()[0]!.content).toContain('- 9:05 Otra cosa'), slow);
    expect(stored()).toHaveLength(1);
  });

  it('lo que se estaba apuntando sigue ahí al volver después de medianoche', async () => {
    await start(mode);
    await show();
    await written();
    fireEvent.change(screen.getByLabelText('Apuntar algo'), { target: { value: 'A medias' } });
    vi.setSystemTime(new Date('2026-12-24T23:10:00Z'));
    act(() => void document.dispatchEvent(new Event('visibilitychange')));
    expect(await screen.findByText('Viernes 25 de diciembre', { exact: false })).toBeVisible();
    expect(await screen.findByLabelText('Apuntar algo')).toHaveValue('A medias');
  });

  it('si ese día está en la papelera, escribir otra vez no la toca', async () => {
    const id = await diaryNoteId('ana', TODAY);
    Object.assign(wrote(TODAY, 'la vieja', id), { is_deleted: true });
    await start(mode);
    await show();
    await written();
    writeNote('la nueva');
    await waitFor(() => expect(stored()).toHaveLength(1), slow);
    expect(stored()[0]!.id).not.toBe(id);
    expect(stored()[0]!.content).toBe('la nueva');
    expect(api.server.rows.get(id)).toMatchObject({ is_deleted: true, content: 'la vieja' });
  });

  it('una nota del día se abre en su página desde un enlace', async () => {
    wrote('2026-12-20', 'el domingo');
    await start(mode);
    await show('/notes?note=d-2026-12-20');
    await waitFor(() => expect(where()).toBe('/day/2026-12-20'));
    expect(await written()).toBe('el domingo');
  });
});

describe('la página del día', () => {
  it('usa la plantilla de cada día que haya puesto la cuenta', async () => {
    api.templates = [
      {
        id: 't',
        name: 'Nota del día',
        title: '',
        content: '# {{fecha}}\nA las {{hora}}',
        folderId: null,
        reminder: null,
        repeat: null,
        isDiary: true,
        version: 1,
      },
    ];
    await start('off');
    await show();
    await waitFor(() => expect(noteText()).toBeInTheDocument());
    expect(noteValue()).toMatch(/A las 9:05$/);
    expect(noteValue()).not.toContain('{{');
  });

  it('añade una plantilla al final del día y lleva a cambiar la de cada día', async () => {
    api.templates = [
      {
        id: 'compra',
        name: 'Compra',
        title: 'Compra',
        content: '- [ ] Pan',
        folderId: null,
        reminder: null,
        repeat: null,
        isDiary: false,
        version: 1,
      },
    ];
    await start('off');
    await show();
    const before = await written();
    fireEvent.click(screen.getByRole('button', { name: 'Más opciones' }));
    fireEvent.click(screen.getByRole('menuitem', { name: /Añadir una plantilla/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Compra' }));
    await waitFor(() => expect(noteValue()).toMatch(/\n- \[ \] Pan$/));
    expect(noteValue().startsWith(before)).toBe(true);
    await waitFor(() => expect(stored()[0]?.content).toBe(noteValue()), slow);

    fireEvent.click(screen.getByRole('button', { name: 'Más opciones' }));
    fireEvent.click(screen.getByRole('menuitem', { name: /Cambiar lo que sale cada día/ }));
    await waitFor(() => expect(where()).toBe('/templates/diario'));
  });

  it('trae lo que quedó del último día escrito, sin cambiarlo, y se deshace', async () => {
    const before = '- [ ] Comprar pilas\n- [x] Pan\n- [ ] Escribir a Carmen';
    wrote('2026-12-23', before);
    await start('off');
    await show();
    const band = await screen.findByRole('button', { name: /Quedaron 2 cosas de ayer/ });
    expect(band).toHaveTextContent('Comprar pilas, Escribir a Carmen');
    fireEvent.click(band);
    expect(noteValue()).toContain('- [ ] Comprar pilas\n- [ ] Escribir a Carmen');
    expect(screen.queryByRole('button', { name: /Quedaron/ })).toBeNull();
    expect(await screen.findByText('Traídas a hoy')).toBeInTheDocument();
    jot('entre medias');
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Deshacer' })));
    expect(noteValue()).not.toContain('Comprar pilas');
    expect(noteValue()).toContain('entre medias');
    expect(stored('2026-12-23')[0]!.content).toBe(before);
  });

  it('un día pasado sale vacío y sin hora al apuntar; uno por venir no tiene donde apuntar', async () => {
    wrote('2026-12-22', '- [ ] Nada que traer aquí');
    await start('off');
    await show('/day/2026-12-23');
    expect(await written()).toBe('');
    expect(title()).toHaveTextContent('Miércoles 23 de diciembreAyer');
    expect(screen.queryByRole('button', { name: /Quedó/ })).toBeNull();
    jot('Se me olvidó esto');
    expect(noteValue()).toBe('- Se me olvidó esto');
    await waitFor(() => expect(stored('2026-12-23')).toHaveLength(1), slow);

    fireEvent.click(screen.getByRole('link', { name: 'Volver a hoy' }));
    await waitFor(() => expect(title()).toHaveTextContent('Jueves 24 de diciembre'));
    fireEvent.click(await screen.findByRole('link', { name: 'Día siguiente' }));
    await waitFor(() => expect(title()).toHaveTextContent('Viernes 25 de diciembreMañana'));
    expect(await written()).toBe(START);
    expect(screen.queryByLabelText('Apuntar algo')).toBeNull();
  });

  it('el calendario marca los días escritos y lleva a ellos', async () => {
    wrote('2026-12-10', 'aquel jueves');
    await start('off');
    await show();
    await written();
    fireEvent.click(within(title()).getByRole('button'));
    const sheet = await screen.findByRole('dialog', { name: 'Calendario' });
    expect(within(sheet).getAllByRole('button', { name: /, escrito$/ })).toHaveLength(1);
    fireEvent.click(within(sheet).getByRole('button', { name: 'Jueves 10 de diciembre, escrito' }));
    await waitFor(() => expect(where()).toBe('/day/2026-12-10'));
    expect(await written()).toBe('aquel jueves');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  describe('lo que te toca en tus grupos', () => {
    const task = (text: string, due: string | null, more: object = {}) => ({
      groupNoteId: 'gn',
      line: 2,
      version: 4,
      text,
      due,
      title: 'Cena del viernes',
      group: { id: 'g', name: 'Casa' },
      ...more,
    });
    const list = () => screen.findByRole('list', { name: 'Te toca' });
    const box = (name: string) => screen.getByRole('checkbox', { name: `Completar: ${name}` });

    it('salen lo de hoy, lo pasado y lo que no tiene día; lo de después, plegado', async () => {
      api.tasks = [
        task('Comprar **pan**', '2026-12-24'),
        task('Pagar la luz', '2026-12-22', { line: 3 }),
        task('Llamar', null, { line: 4, title: '' }),
        task('Turrón', '2026-12-30', { line: 5 }),
      ];
      await start('off');
      await show();
      const rows = within(await list()).getAllByRole('listitem');
      expect(rows.map(row => row.textContent)).toEqual([
        'Comprar panCena del viernes, grupo CasaHoy',
        'Pagar la luzCena del viernes, grupo Casamar 22 dic',
        'LlamarGrupo Casa',
      ]);
      expect(within(rows[0]!).getByRole('link')).toHaveAttribute('href', '/groups?group=g&note=gn');
      fireEvent.click(screen.getByRole('button', { name: '1 más adelante' }));
      expect(screen.getByRole('link', { name: /Turrón/ })).toBeInTheDocument();
    });

    it('marcarla la tacha, y se puede desmarcar con lo que ha contestado el servidor', async () => {
      api.tasks = [task('Pan', null), task('Sal', null, { line: 3 })];
      await start('off');
      await show();
      await list();
      fireEvent.click(box('Pan'));
      await waitFor(() => expect(box('Pan')).toBeChecked());
      await waitFor(() => expect(api.checked).toHaveLength(1));
      expect(api.checked[0]).toEqual({
        groupNoteId: 'gn',
        version: 4,
        line: 2,
        text: 'Pan',
        due: null,
        done: true,
      });
      // La nota ha subido de versión: la otra tarea suya también.
      await waitFor(() => expect(box('Sal')).toBeEnabled());
      fireEvent.click(box('Pan'));
      await waitFor(() => expect(box('Pan')).not.toBeChecked());
      expect(api.checked[1]).toMatchObject({ version: 5, done: false });
      await waitFor(() => expect(box('Sal')).toBeEnabled());
      fireEvent.click(box('Sal'));
      await waitFor(() => expect(api.checked[2]).toMatchObject({ version: 6, line: 3 }));
    });

    it('si la nota ha cambiado lo dice y vuelve a leer la lista', async () => {
      api.tasks = [task('Pan', null)];
      api.taskChanged = true;
      await start('off');
      await show();
      await list();
      api.tasks = [task('Pan integral', null, { version: 9 })];
      fireEvent.click(box('Pan'));
      expect(await screen.findByText(/ha cambiado/)).toBeInTheDocument();
      await waitFor(() => expect(box('Pan integral')).not.toBeChecked());
      expect(screen.queryByRole('checkbox', { name: 'Completar: Pan' })).toBeNull();
    });

    it('si la nota ya había cambiado, las demás se vuelven a leer antes de marcarlas', async () => {
      api.tasks = [task('Pan', null), task('Sal', null, { line: 3 })];
      api.taskMoved = true;
      await start('off');
      await show();
      await list();
      api.tasks = [task('Sal', null, { line: 5, version: 9 })];
      fireEvent.click(box('Pan'));
      await waitFor(() => expect(api.checked).toHaveLength(1));
      await act(() => new Promise(resolve => setTimeout(resolve, 50)));
      expect(box('Pan')).toBeChecked();
      fireEvent.click(box('Sal'));
      await waitFor(() => expect(api.checked[1]).toMatchObject({ version: 9, line: 5 }));
    });

    it('una ya hecha que no se puede desmarcar porque ya no está se va', async () => {
      api.tasks = [task('Pan', null)];
      await start('off');
      await show();
      await list();
      fireEvent.click(box('Pan'));
      await waitFor(() => expect(api.checked).toHaveLength(1));
      api.tasks = [];
      api.taskChanged = true;
      fireEvent.click(box('Pan'));
      expect(await screen.findByText(/ha cambiado/)).toBeInTheDocument();
      await waitFor(() => expect(screen.queryByRole('list', { name: 'Te toca' })).toBeNull());
    });

    it('sin tareas, si no se pueden leer o en otro día, no hay bloque', async () => {
      api.tasks = [task('Pan', null)];
      api.broken = 'get tasks';
      await start('off');
      const view = await show();
      await written();
      await new Promise(resolve => setTimeout(resolve, 50));
      expect(screen.queryByRole('list', { name: 'Te toca' })).toBeNull();
      expect(screen.queryByRole('alert')).toBeNull();
      view.unmount();
      api.broken = '';
      await show('/day/2026-12-23');
      await new Promise(resolve => setTimeout(resolve, 50));
      expect(screen.queryByRole('list', { name: 'Te toca' })).toBeNull();
    });
  });

  it('enseña los recordatorios de hoy, las notas de hoy y lo de hace un año', async () => {
    wrote('2025-12-24', '## Hoy\n- [ ] Cava\n\n## Apuntes\n- 22:10 Cenamos en casa de Ana');
    Object.assign(api.server.put('n', 'Regalos', 'x'), { created_at: '2026-12-24T07:30:00Z' });
    Object.assign(api.server.put('v', 'Vieja', 'x'), { created_at: '2026-12-01T07:30:00Z' });
    const reminder = { statusId: 1, noteId: null, hasTime: true };
    api.pending = [
      { ...reminder, id: 'r1', title: 'Dentista', dateTime: '2026-12-24T16:00:00Z' },
      { ...reminder, id: 'r2', title: 'Otro día', dateTime: '2026-12-26T16:00:00Z' },
    ];
    await start('off');
    await show();
    await written();
    const due = await screen.findByRole('list', { name: 'Recordatorios de hoy' });
    expect(within(due).getAllByRole('listitem')).toHaveLength(1);
    expect(due).toHaveTextContent('Dentista17:00');
    const made = screen.getByRole('region', { name: 'Notas de hoy' });
    expect(within(made).getAllByRole('listitem')).toHaveLength(1);
    expect(made).toHaveTextContent('Regalos8:30');
    expect(screen.getByRole('link', { name: /Hace un año/ })).toHaveAttribute(
      'href',
      '/day/2025-12-24'
    );
    fireEvent.click(within(made).getByRole('button'));
    await waitFor(() => expect(where()).toBe('/notes'));
  });

  it('una dirección que no es un día lleva a hoy', async () => {
    await start('off');
    await show('/day/2026-02-31');
    await waitFor(() => expect(where()).toBe('/day'));
    expect(await written()).toBe(START);
  });
});
