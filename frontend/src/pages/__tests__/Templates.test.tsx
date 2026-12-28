import 'fake-indexeddb/auto';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { StrictMode } from 'react';
import { toast, Toaster } from 'react-hot-toast';
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { noteValue, writeNote } from '../../__tests__/noteText';
import { FoldersProvider } from '../../contexts/FoldersContext';
import { TemplatesProvider } from '../../contexts/TemplatesContext';
import { draftStore } from '../../services/draftStore';
import '../../services/offline/events';
import { destroyDb } from '../../services/offline/db';
import { phone } from '../../services/offline/phone';
import { closeSession } from '../../services/sessionLifecycle';
import { push } from '../../services/push';
import { tokenStore } from '../../services/tokenStore';
import type { NoteTemplate } from '../../types';
import Notes from '../Notes';
import Templates from '../Templates';
import { api } from './fakeApi';

vi.mock('../../contexts/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'ana' }, logout: vi.fn() }),
}));

vi.mock('axios', async () => {
  const actual = await vi.importActual<typeof import('axios')>('axios');
  actual.default.defaults.adapter = async config => (await import('./fakeApi')).adapter(config);
  return actual;
});

const trip: NoteTemplate = {
  id: 'viaje',
  name: 'Mi viaje',
  title: 'Viaje a {{?Destino}}',
  content: 'Salimos el {{fecha}}\n- [ ] Billetes a {{?Destino}}',
  folderId: 1,
  reminder: { days: 1, time: '09:00' },
  repeat: null,
  isDiary: false,
  version: 3,
};
const plain: NoteTemplate = {
  ...trip,
  id: 'compra',
  name: 'Compra',
  title: 'Compra',
  content: '- [ ] Pan',
  folderId: null,
  reminder: null,
};
const slow = { timeout: 4000 };

let go: ReturnType<typeof useNavigate>;
const Where = () => {
  go = useNavigate();
  return <output data-testid="where">{useLocation().pathname}</output>;
};
const where = () => screen.getByTestId('where').textContent;
const show = async (at = '/templates', mode: 'on' | 'off' = 'off') => {
  localStorage.setItem('olympus.phone.ana', mode);
  phone.activate('ana');
  await phone.ready();
  await waitFor(() => expect(phone.state().sync?.state.running ?? false).toBe(false));
  render(
    <StrictMode>
      <MemoryRouter initialEntries={[at]}>
        <TemplatesProvider account="ana">
          <FoldersProvider account="ana">
            <Routes>
              <Route path="/notes" element={<Notes />} />
              <Route path="/templates/:id?" element={<Templates />} />
              <Route path="*" element={null} />
            </Routes>
            <Where />
          </FoldersProvider>
        </TemplatesProvider>
        <Toaster />
      </MemoryRouter>
    </StrictMode>
  );
  await act(async () => void (await phone.ready()));
};
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const write = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const saved = (id: string) => api.templates.find(template => template.id === id);
const notes = () => Array.from(api.server.rows.values());

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-24T08:05:00Z') });
  toast.remove();
  localStorage.clear();
  closeSession();
  draftStore.clear();
  draftStore.activate('ana');
  tokenStore.set('token');
  api.reset();
  api.templates = [trip, plain];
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

describe('la lista', () => {
  it('enseña las tuyas, la del día y las que puedes añadir', async () => {
    await show();
    expect(await screen.findByRole('link', { name: /Mi viaje/ })).toHaveTextContent(
      'Casa · 1 pregunta'
    );
    expect(screen.getByRole('link', { name: /Compra/ })).toHaveTextContent('Sin carpeta');
    expect(screen.getByRole('link', { name: /La usa la nota del día/ })).toBeInTheDocument();
    press('Añadir Libro');
    expect(await screen.findByRole('link', { name: /Libro/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Añadir Libro' })).not.toBeInTheDocument();
  });

  it('si no se pueden cargar, lo dice y deja reintentar', async () => {
    api.broken = 'get templates';
    await show();
    await screen.findByText('No se han podido cargar tus plantillas.');
    api.broken = '';
    press('Reintentar');
    expect(await screen.findByRole('link', { name: /Mi viaje/ })).toBeInTheDocument();
  });
});

describe('empezar una nota', () => {
  it('pregunta, rellena, guarda en su carpeta y pone el recordatorio', async () => {
    await show();
    await screen.findByRole('link', { name: /Mi viaje/ });
    press('Empezar una nota con Mi viaje');
    const sheet = within(await screen.findByRole('dialog', { name: 'Mi viaje' }));
    expect(sheet.getByLabelText('Destino')).toHaveFocus();
    write('Destino', 'Roma');
    expect(sheet.getByText('Viaje a Roma')).toBeInTheDocument();
    expect(sheet.getByText(/En Casa/)).toBeInTheDocument();
    press('Empezar');

    await screen.findByLabelText('Contenido de la nota');
    expect(noteValue()).toBe('Salimos el 24 de diciembre\n- [ ] Billetes a Roma');
    // Sin tocar nada ya está guardada.
    await waitFor(() => expect(notes()).toHaveLength(1), slow);
    expect(notes()[0].title).toBe('Viaje a Roma');
    await waitFor(() => expect(api.casa).toEqual([notes()[0].id]), slow);
    expect(api.server.reminders).toEqual([
      [
        notes()[0].id,
        expect.objectContaining({ title: 'Viaje a Roma', dateTime: '2026-12-25T08:00:00.000Z' }),
      ],
    ]);
  });

  it('la que no pregunta nada se abre directamente, y la plantilla no cambia', async () => {
    await show();
    await screen.findByRole('link', { name: /Compra/ });
    press('Empezar una nota con Compra');
    await screen.findByLabelText('Contenido de la nota');
    await waitFor(() => expect(notes()).toHaveLength(1), slow);
    writeNote('- [x] Pan');
    await waitFor(() => expect(notes()[0].content).toBe('- [x] Pan'), slow);
    expect(saved('compra')).toEqual(plain);
    expect(api.casa).toEqual([]);
  });

  it('funciona sin conexión, aunque no se puedan cambiar', async () => {
    await show('/templates', 'on');
    await screen.findByRole('link', { name: /Compra/ });
    await act(async () => {
      api.server.online = false;
      await phone.state().sync?.request({ pull: true });
    });
    expect(await screen.findByText(/pero no cambiarlas/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Nueva' })).toBeDisabled();
    press('Empezar una nota con Compra');
    await screen.findByLabelText('Contenido de la nota');
    expect(noteValue()).toBe('- [ ] Pan');
  });
});

describe('desde el aviso de una nota que se repite', () => {
  it('con la app cerrada, crea una sola nota ya escrita', async () => {
    await show('/notes?template=compra');
    await screen.findByLabelText('Contenido de la nota');
    expect(noteValue()).toBe('- [ ] Pan');
    await waitFor(() => expect(notes()).toHaveLength(1), slow);
    expect(notes()[0].title).toBe('Compra');
  });

  it('si pregunta algo, lo pregunta antes; cancelar no crea nada', async () => {
    await show('/notes?template=viaje');
    await screen.findByRole('dialog', { name: 'Mi viaje' });
    press('Cancelar');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(notes()).toEqual([]);

    await act(async () => void (await go('/notes?template=viaje')));
    await screen.findByRole('dialog', { name: 'Mi viaje' });
    write('Destino', 'Roma');
    press('Empezar');
    await screen.findByLabelText('Contenido de la nota');
    await waitFor(() => expect(api.casa).toEqual([notes()[0]?.id]), slow);
    expect(notes()).toHaveLength(1);
  });

  it('el recordatorio avisa aunque aún no se sepa qué aparatos hay', async () => {
    vi.spyOn(push, 'hasDevices').mockReturnValue(true);
    api.templates = [{ ...trip, title: 'Riego', content: 'Regar' }];
    await show('/notes?template=viaje');
    await waitFor(() => expect(api.server.reminders).toHaveLength(1), slow);
    expect(api.server.reminders[0][1]).toMatchObject({ sendPush: true, sendEmail: true });
    await waitFor(() => expect(api.casa).toEqual([notes()[0].id]), slow);
  });

  it('con la app abierta usa la plantilla como está ahora', async () => {
    await show('/notes');
    await screen.findByRole('heading', { name: 'Todas las notas' });
    api.templates = [{ ...plain, content: '- [ ] Leche', version: 4 }];
    await act(async () => void (await go('/notes?template=compra')));
    await screen.findByLabelText('Contenido de la nota');
    expect(noteValue()).toBe('- [ ] Leche');
  });

  it('sin conexión sale de la copia del teléfono', async () => {
    await show('/notes', 'on');
    await act(async () => {
      api.server.online = false;
      await phone.state().sync?.request({ pull: true });
    });
    await act(async () => void (await go('/notes?template=compra')));
    await screen.findByLabelText('Contenido de la nota', {}, slow);
    expect(noteValue()).toBe('- [ ] Pan');
  });

  it('si la plantilla ya no está, lo dice y no crea nada', async () => {
    await show('/notes?template=otra');
    expect(await screen.findByText('Esa plantilla ya no existe')).toBeInTheDocument();
    expect(notes()).toEqual([]);
  });

  it('si no se pueden cargar, lo dice', async () => {
    api.broken = 'get templates';
    await show('/notes?template=compra');
    expect(await screen.findByText('No se pudieron cargar tus plantillas')).toBeInTheDocument();
    expect(notes()).toEqual([]);
  });
});

describe('en una nota', () => {
  const blank = '/notes?note=new:00000000-0000-4000-8000-000000000001';
  const strip = () => screen.queryByRole('group', { name: 'Empezar con una plantilla' });
  const choose = async (menu: RegExp) => {
    press('Más acciones');
    fireEvent.click(await screen.findByRole('menuitem', { name: menu }));
  };

  it('la nueva ofrece las plantillas hasta que se escribe', async () => {
    await show(blank);
    await waitFor(() => expect(strip()).toBeInTheDocument());
    expect(within(strip()!).getAllByRole('button')).toHaveLength(2);
    expect(within(strip()!).getByRole('link', { name: 'Ver todas' })).toHaveAttribute(
      'href',
      '/templates'
    );
    expect(screen.queryByRole('button', { name: 'Más acciones' })).not.toBeInTheDocument();
    writeNote('Algo');
    await waitFor(() => expect(strip()).not.toBeInTheDocument());
  });

  it('la tira rellena la nota abierta, con sus preguntas, su carpeta y su recordatorio', async () => {
    await show(blank);
    fireEvent.click(await screen.findByRole('button', { name: 'Mi viaje' }));
    write('Destino', 'Oporto');
    press('Empezar');
    await waitFor(() => expect(noteValue()).toContain('Billetes a Oporto'));
    await waitFor(() => expect(notes()).toMatchObject([{ title: 'Viaje a Oporto' }]), slow);
    expect(strip()).not.toBeInTheDocument();
    await waitFor(() => expect(api.casa).toHaveLength(1), slow);
    expect(api.server.reminders).toHaveLength(1);
  });

  it('añade una plantilla al final sin tocar lo escrito ni el título', async () => {
    await show(blank);
    await screen.findByLabelText('Contenido de la nota');
    write('Título de la nota', 'Mío');
    writeNote('Lo mío');
    await choose(/Añadir una plantilla/);
    fireEvent.click(
      within(await screen.findByRole('dialog', { name: 'Añadir a esta nota' })).getByRole(
        'button',
        { name: 'Compra' }
      )
    );
    expect(await screen.findByText('Añadida Compra')).toBeInTheDocument();
    expect(noteValue()).toBe('Lo mío\n\n- [ ] Pan');
    await waitFor(
      () => expect(notes()).toMatchObject([{ title: 'Mío', content: 'Lo mío\n\n- [ ] Pan' }]),
      slow
    );
  });

  it('el menú no cambia de sitio cuando la nota se guarda con él abierto', async () => {
    await show(blank);
    await screen.findByLabelText('Contenido de la nota');
    writeNote('Maleta');
    press('Más acciones');
    const order = () => screen.getAllByRole('menuitem').map(({ textContent }) => textContent);
    const before = order();
    expect(screen.getByRole('menuitem', { name: 'Poner recordatorio' })).toBeDisabled();
    await waitFor(
      () => expect(screen.getByRole('menuitem', { name: 'Poner recordatorio' })).toBeEnabled(),
      slow
    );
    expect(order()).toEqual(before);
  });

  it('no añade una que no cabe', async () => {
    api.templates = [{ ...plain, content: 'a'.repeat(49_990) }];
    await show(blank);
    await screen.findByLabelText('Contenido de la nota');
    writeNote('Lo mío, que es largo');
    await choose(/Añadir una plantilla/);
    fireEvent.click(await screen.findByRole('button', { name: 'Compra' }));
    expect(await screen.findByText(/No cabe/)).toBeInTheDocument();
    expect(noteValue()).toBe('Lo mío, que es largo');
  });

  it('se guarda como plantilla con las casillas sin marcar, y la nota no cambia', async () => {
    await show(blank);
    await screen.findByLabelText('Contenido de la nota');
    write('Título de la nota', 'Maleta');
    writeNote('- [x] Cepillo');
    await choose(/Guardar como plantilla/);
    expect(screen.getByLabelText('Nombre')).toHaveValue('Maleta');
    write('Nombre', 'Hacer la maleta');
    press('Guardar');
    expect(await screen.findByText('Guardada la plantilla Hacer la maleta')).toBeInTheDocument();
    expect(api.templates.find(({ name }) => name === 'Hacer la maleta')).toMatchObject({
      title: 'Maleta',
      content: '- [ ] Cepillo',
      folderId: null,
      isDiary: false,
    });
    expect(noteValue()).toBe('- [x] Cepillo');
  });

  it('si no se puede guardar la plantilla, lo dice y la hoja sigue abierta', async () => {
    await show(blank);
    await screen.findByLabelText('Contenido de la nota');
    writeNote('Maleta');
    await choose(/Guardar como plantilla/);
    api.broken = 'put templates';
    press('Guardar');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Guardar' })).toBeEnabled());
    expect(screen.getByLabelText('Nombre')).toHaveValue('Maleta');
    expect(api.templates).toHaveLength(2);
  });
});

describe('el editor', () => {
  it('una nueva empieza por el nombre y se guarda sola', async () => {
    await show();
    await screen.findByRole('link', { name: /Compra/ });
    press('Nueva');
    await screen.findByRole('dialog', { name: 'Nombre de la plantilla' });
    await waitFor(() => expect(screen.getByLabelText('Nombre')).toHaveFocus());
    write('Nombre', '  ');
    press('Hecho');
    expect(screen.getByRole('alert')).toHaveTextContent('Ponle un nombre');
    write('Nombre', 'Reunión');
    press('Hecho');
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Plantilla Reunión');
    await waitFor(() => expect(api.templates.map(({ name }) => name)).toContain('Reunión'), slow);
  });

  it('pone la fecha y una pregunta en el texto', async () => {
    await show('/templates/compra');
    await screen.findByLabelText('Contenido de la nota');
    press('Fecha');
    press('Pregunta');
    write('Pregunta', '¿Qué {tienda}?');
    press('Poner la pregunta');
    await waitFor(() => expect(saved('compra')?.content).toContain('{{fecha}}'), slow);
    await waitFor(() => expect(saved('compra')?.content).toContain('{{?¿Qué tienda?}}'), slow);
  });

  it('elige carpeta', async () => {
    await show('/templates/compra');
    fireEvent.click(await screen.findByRole('button', { name: /^Carpeta/ }));
    fireEvent.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: /Casa/ })
    );
    expect(await screen.findByRole('button', { name: /^Carpeta/ })).toHaveTextContent('Casa');
    await waitFor(() => expect(saved('compra')?.folderId).toBe(1), slow);
  });

  it('la del día no tiene carpeta ni nombre, y se crea al cambiarla', async () => {
    await show('/templates/diario');
    await screen.findByLabelText('Contenido de la nota');
    expect(screen.queryByRole('button', { name: /^Carpeta/ })).not.toBeInTheDocument();
    writeNote('Hoy toca');
    await waitFor(
      () =>
        expect(api.templates.filter(({ isDiary }) => isDiary)).toMatchObject([
          { content: 'Hoy toca', version: 1 },
        ]),
      slow
    );
  });

  it('si falla al guardar, lo dice y lo escrito no se pierde', async () => {
    await show('/templates/compra');
    await screen.findByLabelText('Contenido de la nota');
    api.broken = 'put templates';
    writeNote('Leche');
    expect(await screen.findByRole('button', { name: 'Reintentar' }, slow)).toBeInTheDocument();
    expect(noteValue()).toBe('Leche');
    api.broken = '';
    press('Reintentar');
    await waitFor(() => expect(saved('compra')?.content).toBe('Leche'), slow);
  });

  it('quitarla vuelve a la lista y se puede deshacer', async () => {
    await show('/templates/compra');
    await screen.findByLabelText('Contenido de la nota');
    press('Más acciones');
    fireEvent.click(await screen.findByRole('menuitem', { name: /Quitar esta plantilla/ }));
    await waitFor(() => expect(saved('compra')).toBeUndefined(), slow);
    await waitFor(() => expect(where()).toBe('/templates'));
    fireEvent.click(await screen.findByRole('button', { name: 'Deshacer' }));
    await waitFor(() => expect(saved('compra')?.content).toBe('- [ ] Pan'), slow);
  });

  it('una que ya no existe lo dice', async () => {
    await show('/templates/otra');
    expect(await screen.findByText('Esta plantilla ya no está')).toBeInTheDocument();
  });
});
