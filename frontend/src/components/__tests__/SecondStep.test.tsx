import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Mock } from 'vitest';
import api from '../../services/api';
import { SecondStep } from '../SecondStep';

vi.mock('../../services/api', () => ({ default: { get: vi.fn(), post: vi.fn() } }));

const get = api.get as Mock;
const post = api.post as Mock;
const failure = (status: number, code: string, message: string) => ({
  isAxiosError: true,
  response: { status, data: { success: false, error: { code, message } } },
});
const off = { available: true, enabled: false, since: null, rescueLeft: 0 };
const on = { available: true, enabled: true, since: '2026-12-23T10:00:00.000Z', rescueLeft: 9 };
const setup = {
  secret: 'JBSWY3DPEHPK3PXP',
  uri: 'otpauth://totp/Olympus:ana?secret=JBSWY3DPEHPK3PXP',
  rescueCodes: ['AAAA-BBBB-CCCC-DDDD', 'EEEE-FFFF-GGGG-HHHH'],
};
const PASSWORD = 'Tu contraseña de Olympus';
const APP_CODE = 'El código que ves ahora en la aplicación';
const RESCUE = 'Uno de los códigos de rescate que has guardado';

beforeEach(() => {
  get.mockReset().mockResolvedValue({ data: off });
  post.mockReset();
});

it.each([
  ['el servidor no lo conoce', () => get.mockRejectedValue(failure(404, 'NOT_FOUND', 'No'))],
  ['no tiene clave', () => get.mockResolvedValue({ data: { ...off, available: false } })],
])('no queda ni rastro si %s', async (_, prepare) => {
  prepare();
  const { container } = render(<SecondStep />);
  await waitFor(() => expect(get).toHaveBeenCalled());
  await new Promise(done => setTimeout(done));
  expect(container).toBeEmptyDOMElement();
});

it('sin clave en el servidor, quien lo tiene encendido aún puede apagarlo', async () => {
  get.mockResolvedValue({ data: { ...on, available: false } });
  render(<SecondStep />);
  expect(await screen.findByRole('button', { name: 'Apagar' })).toBeInTheDocument();
});

const begin = async () => {
  const user = userEvent.setup();
  post.mockResolvedValueOnce({ data: setup });
  render(<SecondStep />);
  await user.click(await screen.findByRole('button', { name: 'Encender el segundo paso' }));
  await user.type(screen.getByLabelText(PASSWORD), 'buena');
  await user.click(screen.getByRole('button', { name: 'Seguir' }));
  await screen.findByLabelText(APP_CODE);
  return user;
};

it('se enciende con un código de la aplicación y uno de rescate', async () => {
  const user = await begin();
  expect(post).toHaveBeenCalledWith(
    '/account/second-step/start',
    { password: 'buena' },
    { signal: expect.any(AbortSignal) }
  );
  const dialog = within(screen.getByRole('dialog'));
  expect(dialog.getByRole('link', { name: 'Abrir en este dispositivo' })).toHaveAttribute(
    'href',
    setup.uri
  );
  expect(await dialog.findByRole('img', { name: /Código QR/ })).toBeInTheDocument();
  expect(dialog.getByLabelText(/Tus diez códigos/)).toHaveValue(setup.rescueCodes.join('\n'));
  const go = dialog.getByRole('button', { name: 'Encender' });
  await user.type(dialog.getByLabelText(APP_CODE), '123456');
  expect(go).toBeDisabled();
  await user.type(dialog.getByLabelText(RESCUE), setup.rescueCodes[0]);

  post.mockRejectedValueOnce(failure(400, 'SECOND_STEP_WRONG', 'Ese código no es correcto'));
  await user.click(go);
  await waitFor(() => expect(dialog.getByLabelText(APP_CODE)).toHaveFocus());
  expect(dialog.getByLabelText(APP_CODE)).toHaveAccessibleDescription('Ese código no es correcto');

  post.mockResolvedValueOnce({});
  get.mockResolvedValue({ data: { ...on, rescueLeft: 10 } });
  await user.type(dialog.getByLabelText(APP_CODE), '654321');
  await user.click(go);
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(post).toHaveBeenLastCalledWith('/account/second-step/confirm', {
    code: '654321',
    rescueCode: setup.rescueCodes[0],
  });
  expect(screen.getByRole('status')).toHaveTextContent('Segundo paso encendido.');
  expect(await screen.findByText(/desde el 23 de diciembre de 2026/)).toBeInTheDocument();
});

it('si se encendió pero se perdió la respuesta, repetir no da error', async () => {
  const user = await begin();
  await user.type(screen.getByLabelText(APP_CODE), '123456');
  await user.type(screen.getByLabelText(RESCUE), setup.rescueCodes[0]);
  post.mockRejectedValueOnce(failure(409, 'SECOND_STEP_ON', 'Ya está encendido'));
  get.mockResolvedValue({ data: on });
  await user.click(screen.getByRole('button', { name: 'Encender' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(screen.getByRole('button', { name: 'Apagar' })).toBeInTheDocument();
});

it('apagarlo pide la contraseña y un código, y vacía el que no valía', async () => {
  const user = userEvent.setup();
  get.mockResolvedValue({ data: on });
  render(<SecondStep />);
  await user.click(await screen.findByRole('button', { name: 'Apagar' }));
  const dialog = within(screen.getByRole('dialog'));
  const code = dialog.getByLabelText('Código de tu aplicación');
  await user.type(dialog.getByLabelText(PASSWORD), 'buena');
  await user.type(code, '111111');
  post.mockRejectedValueOnce(failure(403, 'SECOND_STEP_WRONG', 'El código no es correcto'));
  await user.click(dialog.getByRole('button', { name: 'Apagar el segundo paso' }));
  await waitFor(() => expect(code).toHaveFocus());
  expect(code).toHaveValue('');

  post.mockResolvedValueOnce({});
  get.mockResolvedValue({ data: off });
  await user.type(code, '222222');
  await user.click(dialog.getByRole('button', { name: 'Apagar el segundo paso' }));
  expect(await screen.findByRole('button', { name: 'Encender el segundo paso' })).toBeVisible();
  expect(post).toHaveBeenLastCalledWith('/account/second-step/disable', {
    password: 'buena',
    code: '222222',
  });
});

it('los códigos nuevos se enseñan aunque se cierre el diálogo antes de que lleguen', async () => {
  const user = userEvent.setup();
  get.mockResolvedValue({ data: on });
  let answer!: (value: unknown) => void;
  post.mockReturnValue(new Promise(yes => (answer = yes)));
  render(<SecondStep />);
  await user.click(await screen.findByRole('button', { name: 'Códigos de rescate nuevos' }));
  await user.type(screen.getByLabelText(PASSWORD), 'buena');
  await user.type(screen.getByLabelText('Código de tu aplicación'), '123456');
  await user.click(screen.getByRole('button', { name: 'Crear códigos nuevos' }));
  await user.keyboard('{Escape}');
  expect(screen.queryByRole('dialog')).toBeNull();
  answer({ data: { rescueCodes: ['ZZZZ-YYYY'] } });
  expect(await screen.findByLabelText(/Tus diez códigos/)).toHaveValue('ZZZZ-YYYY');
});
