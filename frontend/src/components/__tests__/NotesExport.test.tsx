import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Mock } from 'vitest';
import api from '../../services/api';
import { authService } from '../../services/auth';
import { closeSession } from '../../services/sessionLifecycle';
import { NotesExport } from '../NotesExport';

vi.mock('../../services/api', () => ({ default: { get: vi.fn() } }));
vi.mock('../../services/auth', () => ({ authService: { refreshMediaCookies: vi.fn() } }));

const get = api.get as Mock;
const refresh = authService.refreshMediaCookies as Mock;
const click = vi.spyOn(HTMLAnchorElement.prototype, 'click');
const button = () => screen.getByRole('button', { name: 'Descargar todas mis notas' });

beforeEach(() => {
  get
    .mockReset()
    .mockResolvedValue({ data: { notes: 1204, imageCount: 1, imageBytes: 2_400_000 } });
  refresh.mockReset().mockResolvedValue('');
  click.mockReset().mockImplementation(() => {});
});

it('renueva la cookie, dice lo que lleva y deja la descarga al navegador', async () => {
  render(<NotesExport />);
  await userEvent.click(button());
  await waitFor(() =>
    expect(screen.getByRole('status')).toHaveTextContent(
      'La descarga ha empezado: 1204 notas y 1 imagen (2 MB).'
    )
  );
  expect(refresh.mock.invocationCallOrder[0]).toBeLessThan(get.mock.invocationCallOrder[0]);
  const link = click.mock.contexts[0] as HTMLAnchorElement;
  expect(link.getAttribute('href')).toBe('/api/media/export');
  expect(link.hasAttribute('download')).toBe(true);
  expect(button()).toBeEnabled();
});

it('si no se puede, lo explica, no descarga nada y deja repetir', async () => {
  get.mockRejectedValueOnce({
    isAxiosError: true,
    response: {
      status: 409,
      data: { success: false, error: { code: 'EXPORT_BUSY', message: 'Ya hay una en marcha.' } },
    },
  });
  render(<NotesExport />);
  await userEvent.click(button());
  expect(await screen.findByRole('alert')).toHaveTextContent('Ya hay una en marcha.');
  expect(click).not.toHaveBeenCalled();
  await userEvent.click(button());
  await waitFor(() => expect(click).toHaveBeenCalledTimes(1));
  expect(screen.queryByRole('alert')).toBeNull();
});

it.each([
  ['se sale de la página', (leave: () => void) => leave()],
  ['se cierra la sesión', () => closeSession()],
])('no descarga nada si mientras se prepara %s', async (_name, interrupt) => {
  let answer!: (value: unknown) => void;
  get.mockReturnValue(new Promise(resolve => (answer = resolve)));
  const { unmount } = render(<NotesExport />);
  await userEvent.click(button());
  expect(screen.getByRole('button', { name: 'Preparando...' })).toBeDisabled();
  await act(async () => {
    interrupt(unmount);
    answer({ data: { notes: 1, imageCount: 0, imageBytes: 0 } });
  });
  expect(click).not.toHaveBeenCalled();
});
