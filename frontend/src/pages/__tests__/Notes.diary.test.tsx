import 'fake-indexeddb/auto';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { toast } from 'react-hot-toast';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { FoldersProvider, useFolders } from '../../contexts/FoldersContext';
import { useNotes } from '../../hooks/useNotes';
import { draftStore } from '../../services/draftStore';
import { newNote } from '../../services/newNote';
import '../../services/offline/events';
import { destroyDb } from '../../services/offline/db';
import { phone } from '../../services/offline/phone';
import { closeSession } from '../../services/sessionLifecycle';
import { tokenStore } from '../../services/tokenStore';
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

const cards = () =>
  Array.from(document.querySelectorAll('[data-note-id]'), tile =>
    tile.getAttribute('data-note-id')
  );
const start = async (mode: 'on' | 'off') => {
  localStorage.setItem('olympus.phone.ana', mode);
  phone.activate('ana');
  await phone.ready();
  await waitFor(() => expect(phone.state().sync?.state.running ?? false).toBe(false));
};
const show = async (at: string, page = <Notes />) => {
  render(
    <MemoryRouter initialEntries={[at]}>
      <FoldersProvider account="ana">
        <Routes>
          <Route path="/notes" element={page} />
        </Routes>
      </FoldersProvider>
    </MemoryRouter>
  );
  await act(async () => void (await phone.ready()));
};

const DAY = '00000000-0000-8000-8000-00000000000d';
const Writer = () => {
  const { groups } = useFolders();
  const { saveNote } = useNotes();
  const write = () => {
    const id = `new:${DAY}`;
    newNote.starts(id, { diaryDay: '2026-12-24' });
    return saveNote(id, { title: '2026-12-24', content: 'hola' });
  };
  return (
    <>
      <button onClick={() => void write()}>Escribir</button>
      <output>{groups.map(({ name }) => name).join()}</output>
    </>
  );
};

beforeEach(() => {
  toast.remove();
  localStorage.clear();
  closeSession();
  draftStore.clear();
  draftStore.activate('ana');
  tokenStore.set('token');
  api.reset();
  api.server.put('a', 'Compra', 'pan de centeno');
});
afterEach(async () => {
  await act(async () => {
    closeSession();
    await phone.logout();
  });
  await new Promise(resolve => setTimeout(resolve, 20));
  await destroyDb('ana');
});

describe.each(['on', 'off'] as const)('el diario, con la copia del teléfono en %s', mode => {
  it('no se mezcla con Todas; sale en su carpeta y en la búsqueda', async () => {
    Object.assign(api.server.put('d', '2026-12-24', 'cena con centeno'), {
      diary_day: '2026-12-24',
    });
    await start(mode);
    await show('/notes');
    await waitFor(() => expect(cards()).toEqual(['a']));
    fireEvent.change(screen.getByLabelText('Buscar en notas'), { target: { value: 'centeno' } });
    const found = await screen.findByRole('region', { name: 'En el diario' });
    expect(found.querySelector('[data-note-id="d"]')).not.toBeNull();
    expect(screen.queryByText(/Ninguna nota coincide/)).toBeNull();
    fireEvent.change(screen.getByLabelText('Buscar en notas'), { target: { value: '' } });
    await waitFor(() => expect(cards()).toEqual(['a']));
    fireEvent.click(
      within(screen.getByRole('navigation', { name: /carpetas/i })).getByRole('link', {
        name: /Diario/,
      })
    );
    await waitFor(() => expect(cards()).toEqual(['d']));
  });

  it('la carpeta aparece con la primera nota del día', async () => {
    await start(mode);
    await show('/notes', <Writer />);
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(/Casa$/));
    await act(async () => void fireEvent.click(screen.getByText('Escribir')));
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(/Diario/));
    expect(api.server.rows.get(DAY)).toMatchObject({
      diary_day: '2026-12-24',
      content: 'hola',
    });
  });

  it('si otro aparato ya escribió ese día, no se pierde ninguno de los dos', async () => {
    await start(mode);
    Object.assign(api.server.put(DAY, '2026-12-24', 'del otro'), { diary_day: '2026-12-24' });
    await show('/notes', <Writer />);
    await act(async () => void fireEvent.click(screen.getByText('Escribir')));
    const here = () => [
      ...Array.from(api.server.rows.values(), row => row.content),
      ...(phone.state().store?.pending() ?? []).map(entry => entry.content),
    ];
    await waitFor(() => expect(here()).toEqual(expect.arrayContaining(['del otro', 'hola'])));
    expect(api.server.rows.get(DAY)!.content).toBe('del otro');
  });
});
