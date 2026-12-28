import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { startRegistration } from '@simplewebauthn/browser';
import type { Mock } from 'vitest';
import api from '../../services/api';
import { canUsePasskeys } from '../../services/passkeySupport';
import { Passkeys } from '../Passkeys';

vi.mock('../../services/api', () => ({
  default: { get: vi.fn(), post: vi.fn(), patch: vi.fn() },
}));
vi.mock('@simplewebauthn/browser', () => ({
  startRegistration: vi.fn(),
  WebAuthnAbortService: { cancelCeremony: vi.fn() },
}));
vi.mock('../../services/passkeySupport', async original => ({
  ...(await original<typeof import('../../services/passkeySupport')>()),
  canUsePasskeys: vi.fn(),
}));

const get = api.get as Mock;
const post = api.post as Mock;
const patch = api.patch as Mock;
const create = startRegistration as Mock;
const passkey = {
  id: 'p1',
  name: 'Portátil',
  createdAt: '2026-12-23T10:00:00.000Z',
  lastUsedAt: null,
};
const failure = (status: number, code: string, message: string) => ({
  isAxiosError: true,
  response: { status, data: { success: false, error: { code, message } } },
});
const onCount = vi.fn();
const show = () => render(<Passkeys onCount={onCount} />);
const PASSWORD = 'Tu contraseña de Olympus';

beforeEach(() => {
  onCount.mockReset();
  (canUsePasskeys as Mock).mockReturnValue(true);
  get.mockReset().mockResolvedValue({ data: { passkeys: [passkey] } });
  post.mockReset();
  patch.mockReset();
  create.mockReset().mockResolvedValue({ id: 'c1' });
});

it('apagadas en el servidor, no queda ni rastro', async () => {
  get.mockRejectedValue(failure(404, 'NOT_FOUND', 'No existe'));
  const { container } = show();
  await waitFor(() => expect(get).toHaveBeenCalled());
  await new Promise(done => setTimeout(done));
  expect(container).toBeEmptyDOMElement();
  expect(onCount).not.toHaveBeenCalled();
});

it('si la lista falla, lo dice y deja reintentar', async () => {
  get.mockRejectedValueOnce(failure(503, 'AUTH_UNAVAILABLE', 'Ahora no se puede'));
  show();
  expect(await screen.findByRole('alert')).toHaveTextContent('Ahora no se puede');
  await userEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
  expect(await screen.findByRole('listitem')).toHaveTextContent('Portátil');
  expect(screen.queryByRole('alert')).toBeNull();
});

it('enseña cuándo se creó y cuándo se usó cada una', async () => {
  get.mockResolvedValue({
    data: {
      passkeys: [passkey, { ...passkey, id: 'p2', lastUsedAt: '2026-12-24T10:00:00.000Z' }],
    },
  });
  show();
  const [first, second] = await screen.findAllByRole('listitem');
  expect(first).toHaveTextContent('Creada el 23 de diciembre de 2026. Sin usar.');
  expect(second).toHaveTextContent(/Último uso: 24 dic 2026/);
  expect(onCount).toHaveBeenLastCalledWith(2);
});

it('añade una con la contraseña y el nombre propuesto', async () => {
  const user = userEvent.setup();
  get.mockResolvedValue({ data: { passkeys: [] } });
  post
    .mockRejectedValueOnce(failure(403, 'REAUTH_FAILED', 'Contraseña incorrecta'))
    .mockResolvedValueOnce({ data: { challenge: 'reto' } })
    .mockResolvedValueOnce({ data: passkey });
  show();
  const open = await screen.findByRole('button', { name: 'Añadir una passkey' });
  await user.click(open);
  const dialog = within(screen.getByRole('dialog', { name: 'Añadir una passkey' }));
  expect(dialog.getByLabelText('Nombre')).not.toHaveValue('');
  await user.clear(dialog.getByLabelText('Nombre'));
  await user.type(dialog.getByLabelText('Nombre'), ' Portátil ');
  const submit = dialog.getByRole('button', { name: 'Añadir passkey' });
  expect(submit).toBeDisabled();
  const password = dialog.getByLabelText(PASSWORD);
  await user.type(password, 'mala');
  await user.click(submit);
  await waitFor(() => expect(password).toHaveAccessibleDescription('Contraseña incorrecta'));
  expect(password).toHaveFocus();
  expect(create).not.toHaveBeenCalled();
  await user.clear(password);
  await user.type(password, 'buena');
  await user.click(submit);

  expect(await screen.findByRole('listitem')).toHaveTextContent('Portátil');
  expect(post).toHaveBeenNthCalledWith(
    2,
    '/account/passkeys/options',
    { password: 'buena' },
    { signal: expect.any(AbortSignal) }
  );
  expect(create).toHaveBeenCalledWith({ optionsJSON: { challenge: 'reto' } });
  expect(post).toHaveBeenLastCalledWith('/account/passkeys', {
    name: 'Portátil',
    response: { id: 'c1' },
  });
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.getByRole('status')).toHaveTextContent('Passkey «Portátil» añadida.');
  await waitFor(() => expect(open).toHaveFocus());
  expect(onCount).toHaveBeenLastCalledWith(1);
});

it.each([
  ['NotAllowedError', 'status', 'No se ha añadido. Puedes intentarlo otra vez.'],
  ['InvalidStateError', 'alert', 'Este dispositivo ya tiene una passkey de tu cuenta.'],
  ['SecurityError', 'alert', 'No se ha podido crear la passkey en este navegador.'],
])('un %s del navegador deja el formulario abierto', async (name, role, text) => {
  const user = userEvent.setup();
  post.mockResolvedValue({ data: {} });
  create.mockRejectedValue(Object.assign(new Error('interno'), { name }));
  show();
  await user.click(await screen.findByRole('button', { name: 'Añadir una passkey' }));
  const dialog = within(screen.getByRole('dialog'));
  await user.type(dialog.getByLabelText(PASSWORD), 'buena');
  await user.click(dialog.getByRole('button', { name: 'Añadir passkey' }));
  await waitFor(() => expect(dialog.getByRole(role)).toHaveTextContent(text));
  expect(dialog.getByRole('button', { name: 'Añadir passkey' })).toBeEnabled();
  expect(post).toHaveBeenCalledOnce();
});

it('cerrar la ventana antes de tiempo no llega a crearla', async () => {
  const user = userEvent.setup();
  let answer!: (value: unknown) => void;
  post.mockReturnValue(new Promise(yes => (answer = yes)));
  show();
  await user.click(await screen.findByRole('button', { name: 'Añadir una passkey' }));
  const dialog = within(screen.getByRole('dialog'));
  await user.type(dialog.getByLabelText(PASSWORD), 'buena');
  await user.click(dialog.getByRole('button', { name: 'Añadir passkey' }));
  await user.keyboard('{Escape}');
  answer({ data: {} });
  await new Promise(done => setTimeout(done));
  expect(create).not.toHaveBeenCalled();
});

it('cambia el nombre sin pedir la contraseña', async () => {
  const user = userEvent.setup();
  patch.mockResolvedValue({ data: { ...passkey, name: 'Sobremesa' } });
  show();
  await user.click(await screen.findByRole('button', { name: 'Cambiar el nombre de Portátil' }));
  const dialog = within(screen.getByRole('dialog', { name: 'Cambiar el nombre' }));
  expect(dialog.queryByLabelText(PASSWORD)).toBeNull();
  const name = dialog.getByLabelText('Nombre');
  expect(name).toHaveValue('Portátil');
  await user.clear(name);
  await user.type(name, 'Sobremesa');
  await user.click(dialog.getByRole('button', { name: 'Guardar' }));
  expect(await screen.findByRole('listitem')).toHaveTextContent('Sobremesa');
  expect(patch).toHaveBeenCalledWith('/account/passkeys/p1', { name: 'Sobremesa' });
});

it.each([
  ['la quita', () => post.mockResolvedValue({})],
  ['si ya no estaba, también', () => post.mockRejectedValue(failure(404, 'NOT_FOUND', 'Ya no'))],
])('quitar con la contraseña: %s', async (_, prepare) => {
  const user = userEvent.setup();
  prepare();
  show();
  await user.click(await screen.findByRole('button', { name: 'Quitar la passkey Portátil' }));
  const dialog = within(screen.getByRole('dialog', { name: '¿Quitar la passkey «Portátil»?' }));
  await user.type(dialog.getByLabelText(PASSWORD), 'buena');
  await user.click(dialog.getByRole('button', { name: 'Quitar passkey' }));
  await waitFor(() => expect(screen.queryByRole('listitem')).toBeNull());
  expect(post).toHaveBeenCalledWith('/account/passkeys/p1/remove', { password: 'buena' });
  expect(screen.getByRole('status')).toHaveTextContent('Passkey «Portátil» quitada.');
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Añadir una passkey' })).toHaveFocus()
  );
  expect(onCount).toHaveBeenLastCalledWith(0);
});

it('donde no se pueden usar, se ven y se quitan pero no se añaden', async () => {
  (canUsePasskeys as Mock).mockReturnValue(false);
  show();
  expect(await screen.findByRole('button', { name: /^Quitar/ })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Añadir una passkey' })).toBeNull();
});

it('con el segundo paso encendido, pide también el código', async () => {
  const user = userEvent.setup();
  show();
  await user.click(await screen.findByRole('button', { name: 'Añadir una passkey' }));
  const dialog = within(screen.getByRole('dialog'));
  await user.type(dialog.getByLabelText(PASSWORD), 'buena');
  post.mockRejectedValueOnce(failure(403, 'SECOND_STEP_CODE_NEEDED', 'Escribe también el código'));
  await user.click(dialog.getByRole('button', { name: 'Añadir passkey' }));
  const code = await dialog.findByLabelText('Código de tu aplicación');
  await waitFor(() => expect(code).toHaveFocus());
  expect(code).toHaveAccessibleDescription('Escribe también el código');
  post.mockRejectedValueOnce(failure(403, 'SECOND_STEP_WRONG', 'El código no es correcto'));
  await user.type(code, '123456');
  await user.click(dialog.getByRole('button', { name: 'Añadir passkey' }));
  await waitFor(() => expect(code).toHaveAccessibleDescription('El código no es correcto'));
  expect(post.mock.lastCall).toEqual([
    '/account/passkeys/options',
    { password: 'buena', code: '123456' },
    expect.anything(),
  ]);
});
