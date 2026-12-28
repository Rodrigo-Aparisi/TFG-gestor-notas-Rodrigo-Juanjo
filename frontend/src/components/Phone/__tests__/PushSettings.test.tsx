import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import toast, { Toaster } from 'react-hot-toast';
import { push, type PushState, type PushStatus } from '../../../services/push';
import type { PushDevice } from '../../../types';
import { PushOffer } from '../PushOffer';
import { PushSettings } from '../PushSettings';

vi.mock('../../../services/push', () => ({
  deviceName: () => 'Android, Chrome',
  push: {
    subscribe: vi.fn(),
    state: vi.fn(),
    activate: vi.fn(),
    enable: vi.fn(),
    remove: vi.fn(),
    configure: vi.fn(),
    test: vi.fn(),
  },
}));
vi.mock('../../../contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'ana' } }) }));
const service = vi.mocked(push);

const yesterday = new Date(Date.now() - 86_400_000).toISOString();
const device = (id: string, name: string): PushDevice => ({
  id,
  name,
  kind: 'phone',
  current: false,
  createdAt: yesterday,
  lastUsedAt: yesterday,
});
const settings = {
  reminders: true,
  digest: true,
  sharedNew: true,
  sharedChanged: false,
  tasks: true,
  showTitle: true,
};
let state: PushState;
let tell = () => undefined as void;
const become = (status: PushStatus, devices: PushDevice[] = []) => {
  state = {
    status,
    account: { publicKey: 'k', settings: devices.length ? settings : null, devices },
    device: status === 'on' ? 'mio' : null,
  };
  tell();
};

beforeEach(() => {
  toast.remove();
  localStorage.clear();
  service.subscribe.mockImplementation(listener => {
    tell = listener;
    return () => undefined;
  });
  service.state.mockImplementation(() => state);
});

describe('la banda de Recordatorios', () => {
  it('explica antes de pedir el permiso y, activado, ofrece probarlo', async () => {
    become('off');
    service.enable.mockImplementation(async () => {
      act(() => become('on', [device('mio', 'Android, Chrome')]));
      return 'on';
    });
    render(
      <>
        <PushOffer />
        <Toaster />
      </>
    );
    await userEvent.click(screen.getByRole('button', { name: 'Activar' }));
    expect(service.enable).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Activar avisos' }));
    expect(await screen.findByText(/Este teléfono ya te avisa/)).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByRole('region')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Probar' }));
    expect(service.test).toHaveBeenCalled();
  });

  it('si el sistema lo prohíbe, dice dónde se cambia', async () => {
    become('off');
    service.enable.mockImplementation(async () => {
      act(() => become('blocked'));
      return 'blocked';
    });
    render(<PushOffer />);
    await userEvent.click(screen.getByRole('button', { name: 'Activar' }));
    await userEvent.click(screen.getByRole('button', { name: 'Activar avisos' }));
    expect(
      await screen.findByRole('dialog', { name: 'Este teléfono tiene los avisos bloqueados' })
    ).toHaveTextContent('Mantén pulsado el icono de Olympus');
  });

  it('"Ahora no" la quita para siempre aquí', async () => {
    become('off');
    const view = render(<PushOffer />);
    await userEvent.click(screen.getByRole('button', { name: 'Activar' }));
    await userEvent.click(screen.getByRole('button', { name: 'Ahora no' }));
    view.unmount();
    render(<PushOffer />);
    expect(screen.queryByRole('region')).toBeNull();
  });
});

describe('los ajustes', () => {
  const show = () => render(<PushSettings onInstall={vi.fn()} />);

  it('sin llaves en el servidor no salen, y sin ningún aparato solo se pueden activar', () => {
    become('unavailable');
    const view = show();
    expect(view.container).toBeEmptyDOMElement();
    act(() => become('off'));
    expect(screen.getAllByRole('switch')).toEqual([
      screen.getByRole('switch', { name: /Avisos en este teléfono/, checked: false }),
    ]);
  });

  it('cada cosa se enciende por separado y los otros aparatos se pueden quitar', async () => {
    become('on', [device('mio', 'Android, Chrome'), device('otro', 'Windows, Edge')]);
    show();
    await userEvent.click(screen.getByRole('switch', { name: /Cambios en notas/, checked: false }));
    expect(service.configure).toHaveBeenCalledWith({ sharedChanged: true });
    await userEvent.click(screen.getByRole('switch', { name: /Tareas para ti/, checked: true }));
    expect(service.configure).toHaveBeenCalledWith({ tasks: false });
    expect(screen.getByText('Último uso, ayer')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /^Quitar/ })).toHaveLength(1);
    await userEvent.click(screen.getByRole('button', { name: 'Quitar Windows, Edge' }));
    expect(service.remove).toHaveBeenCalledWith('otro');
    await waitFor(() => expect(screen.getByRole('switch', { name: /Avisos en/ })).toBeEnabled());
    await userEvent.click(screen.getByRole('switch', { name: /Avisos en/ }));
    expect(service.remove).toHaveBeenLastCalledWith('mio');
  });

  it('bloqueado aquí, lo de la cuenta se puede seguir cambiando', () => {
    become('blocked', [device('otro', 'iPhone, Safari')]);
    show();
    const panel = within(screen.getByRole('region', { name: 'Avisos' }));
    expect(panel.getByRole('button', { name: 'Ya lo he cambiado' })).toBeInTheDocument();
    expect(panel.getByRole('switch', { name: /Resumen/ })).toBeInTheDocument();
  });
});
