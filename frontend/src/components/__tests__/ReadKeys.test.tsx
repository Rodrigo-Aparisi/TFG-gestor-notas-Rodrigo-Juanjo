import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Mock } from 'vitest';
import api, { noteService } from '../../services/api';
import { ConfirmHost } from '../ConfirmHost';
import { ReadKeys } from '../ReadKeys';

vi.mock('../../services/api', () => ({
  default: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() },
  noteService: { getGroups: vi.fn() },
}));

const get = api.get as Mock;
const post = api.post as Mock;
const patch = api.patch as Mock;
const remove = api.delete as Mock;
const key = {
  id: 'a1',
  name: 'Portátil',
  purpose: 'asistente',
  autonomy: 'lee',
  allNotes: false,
  folders: [{ id: 7, name: 'Trabajo' }],
  reminders: true,
  createdAt: '2026-12-23T10:00:00.000Z',
  expiresAt: '2027-03-23T10:00:00.000Z',
  lastUsedAt: null,
  expired: false,
};
const failure = (status: number, code: string, message: string) => ({
  isAxiosError: true,
  response: { status, data: { success: false, error: { code, message } } },
});
const show = () =>
  render(
    <>
      <ReadKeys />
      <ConfirmHost />
    </>
  );

beforeEach(() => {
  get.mockReset().mockResolvedValue({ data: { keys: [key] } });
  post.mockReset();
  patch.mockReset();
  remove.mockReset().mockResolvedValue({});
  (noteService.getGroups as Mock).mockReset().mockResolvedValue({
    groups: [
      { id: '7', name: 'Trabajo' },
      { id: '8', name: 'Casa' },
    ],
  });
});

it('dice qué puede leer cada llave, cuándo caduca y si se ha usado', async () => {
  get.mockResolvedValue({
    data: {
      keys: [
        key,
        { ...key, id: 'a2', name: 'Vieja', folders: [], reminders: false, expired: true },
      ],
    },
  });
  show();
  const [first, second] = await screen.findAllByRole('listitem');
  expect(first).toHaveTextContent(
    'Para un asistente: solo lee. Carpeta: Trabajo. También tus recordatorios.'
  );
  expect(first).toHaveTextContent('Caduca el 23 de marzo de 2027. Sin usar.');
  expect(second).toHaveTextContent('Ninguna nota: ya no existen sus carpetas.');
  expect(second).toHaveTextContent('Caducó el 23 de marzo de 2027.');
});

it('crea una llave limitada a una carpeta y la enseña hasta que se guarda', async () => {
  const user = userEvent.setup();
  const copied = vi.spyOn(navigator.clipboard, 'writeText');
  get.mockResolvedValue({ data: { keys: [] } });
  post
    .mockRejectedValueOnce(failure(403, 'REAUTH_FAILED', 'Contraseña incorrecta'))
    .mockResolvedValueOnce({ data: { key, token: 'secreto' } });
  show();
  await user.click(screen.getByRole('button', { name: 'Crear una llave' }));
  const dialog = within(screen.getByRole('dialog'));
  const submit = dialog.getByRole('button', { name: 'Crear llave' });
  await user.type(dialog.getByLabelText('Nombre'), ' Portátil ');
  await user.type(dialog.getByLabelText('Tu contraseña de Olympus'), 'mala');
  await waitFor(() => expect(dialog.getByLabelText('Solo algunas carpetas')).toBeEnabled());
  await user.click(dialog.getByLabelText('Solo algunas carpetas'));
  expect(submit).toBeDisabled();
  await user.click(dialog.getByLabelText('Trabajo'));
  await user.click(submit);

  const password = dialog.getByLabelText('Tu contraseña de Olympus');
  await waitFor(() => expect(password).toHaveAccessibleDescription('Contraseña incorrecta'));
  expect(password).toHaveFocus();
  await user.clear(password);
  await user.type(password, 'buena');
  await user.click(submit);

  const command = await screen.findByLabelText(/Para Claude Code/);
  expect(post).toHaveBeenLastCalledWith('/account/read-keys', {
    name: 'Portátil',
    purpose: 'asistente',
    days: 90,
    allNotes: false,
    folderIds: [7],
    reminders: false,
    autonomy: 'lee',
    password: 'buena',
  });
  expect(screen.queryByRole('dialog')).toBeNull();
  await waitFor(() =>
    expect(screen.getByRole('heading', { name: 'Llave «Portátil» creada' })).toHaveFocus()
  );
  expect(command).toHaveValue(
    `claude mcp add --scope user --transport http olympus ${window.location.origin}/api/mcp --header "Authorization: Bearer secreto"`
  );
  await user.click(screen.getByRole('button', { name: 'Copiar la llave' }));
  expect(copied).toHaveBeenCalledWith('secreto');

  await user.click(screen.getByRole('button', { name: 'Ya la he guardado' }));
  expect(screen.queryByDisplayValue(/secreto/)).toBeNull();
  expect(screen.getByRole('listitem')).toHaveTextContent('Portátil');
});

it('la de Obsidian avisa de lo que puede hacer, no lleva recordatorios y enseña los pasos', async () => {
  const user = userEvent.setup();
  const obsidian = { ...key, id: 'o1', name: 'PC', purpose: 'obsidian', allNotes: true };
  get.mockResolvedValue({ data: { keys: [] } });
  post.mockResolvedValue({
    data: { key: { ...obsidian, folders: [], reminders: false }, token: 'olk_secreto' },
  });
  show();
  await user.click(screen.getByRole('button', { name: 'Crear una llave' }));
  const dialog = within(screen.getByRole('dialog'));
  // Marcados antes de cambiar de idea: no pueden viajar escondidos, el servidor los rechaza.
  await user.click(dialog.getByLabelText('También todos mis recordatorios'));
  await user.click(dialog.getByRole('radio', { name: /^Escribe solo/ }));
  expect(dialog.queryByText(/mandarlas a la papelera/)).toBeNull();
  await user.click(dialog.getByLabelText(/^Obsidian/));
  expect(dialog.getByText(/mandarlas a la papelera/)).toBeInTheDocument();
  expect(dialog.queryByLabelText('También todos mis recordatorios')).toBeNull();
  expect(dialog.queryByRole('group', { name: 'Qué puede hacer solo' })).toBeNull();
  await user.type(dialog.getByLabelText('Nombre'), 'PC');
  await user.type(dialog.getByLabelText('Tu contraseña de Olympus'), 'buena');
  await user.click(dialog.getByRole('button', { name: 'Crear llave' }));

  expect(await screen.findByLabelText('La llave')).toHaveValue('olk_secreto');
  expect(post.mock.lastCall![1]).toMatchObject({
    purpose: 'obsidian',
    reminders: false,
    autonomy: 'lee',
  });
  expect(screen.getByLabelText('La dirección')).toHaveValue(window.location.origin);
  expect(screen.queryByLabelText(/Claude Code/)).toBeNull();
  // Ninguna orden lleva la llave: quedaría en el historial del terminal.
  expect(screen.getAllByDisplayValue(/olk_secreto/)).toHaveLength(1);

  await user.click(screen.getByRole('button', { name: 'Quitar la llave PC' }));
  expect(await screen.findByText(/La bóveda dejará de sincronizarse/)).toBeInTheDocument();
});

it('si el navegador no deja copiar, deja la llave seleccionada', async () => {
  const user = userEvent.setup();
  vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('no'));
  post.mockResolvedValue({ data: { key: { ...key, id: 'a3' }, token: 'secreto' } });
  show();
  await user.click(screen.getByRole('button', { name: 'Crear una llave' }));
  await user.type(screen.getByLabelText('Nombre'), 'Portátil');
  await user.type(screen.getByLabelText('Tu contraseña de Olympus'), 'buena');
  await user.click(screen.getByRole('button', { name: 'Crear llave' }));
  await user.click(await screen.findByRole('button', { name: 'Copiar la llave' }));
  const field = screen.getByLabelText<HTMLTextAreaElement>(/la llave sola/);
  expect(field).toHaveFocus();
  expect(field.selectionEnd).toBe('secreto'.length);
  expect(screen.getByText(/Está seleccionado/)).toBeInTheDocument();
});

it('quita una llave solo tras confirmarlo, y si falla la deja en la lista', async () => {
  show();
  const quit = () => screen.getByRole('button', { name: 'Quitar la llave Portátil' });
  await screen.findByRole('listitem');
  await userEvent.click(quit());
  await userEvent.click(await screen.findByRole('button', { name: 'Cancelar' }));
  expect(remove).not.toHaveBeenCalled();

  remove.mockRejectedValueOnce(failure(500, 'INTERNAL_ERROR', 'x'));
  await userEvent.click(quit());
  await userEvent.click(await screen.findByRole('button', { name: 'Quitar llave' }));
  expect(await screen.findByRole('alert')).toBeInTheDocument();
  expect(screen.getByRole('listitem')).toBeInTheDocument();

  await userEvent.click(quit());
  await userEvent.click(await screen.findByRole('button', { name: 'Quitar llave' }));
  await waitFor(() => expect(screen.queryByRole('listitem')).toBeNull());
  expect(remove).toHaveBeenLastCalledWith('/account/read-keys/a1');
});

it('al crear la de un asistente se elige qué hace solo, y el nivel más alto avisa del riesgo', async () => {
  const user = userEvent.setup();
  get.mockResolvedValue({ data: { keys: [] } });
  post.mockResolvedValue({ data: { key: { ...key, autonomy: 'escribe' }, token: 'secreto' } });
  show();
  await user.click(screen.getByRole('button', { name: 'Crear una llave' }));
  const dialog = within(screen.getByRole('dialog'));
  const levels = within(dialog.getByRole('group', { name: 'Qué puede hacer solo' }));
  expect(levels.getAllByRole('radio')).toHaveLength(4);
  expect(levels.getByRole('radio', { name: /^Solo lee/ })).toBeChecked();
  expect(dialog.queryByText(/Un texto engañoso/)).toBeNull();
  await user.click(levels.getByRole('radio', { name: /^Escribe solo/ }));
  expect(dialog.getByText(/Un texto engañoso/)).toBeInTheDocument();
  await user.type(dialog.getByLabelText('Nombre'), 'Portátil');
  await user.type(dialog.getByLabelText('Tu contraseña de Olympus'), 'buena');
  await user.click(dialog.getByRole('button', { name: 'Crear llave' }));
  await screen.findByLabelText(/Para Claude Code/);
  expect(post.mock.lastCall![1]).toMatchObject({ autonomy: 'escribe' });
  expect(screen.getByRole('listitem')).toHaveTextContent('Para un asistente: escribe solo.');
});

describe('cambiar el nivel de una llave', () => {
  const openLevels = async (user: ReturnType<typeof userEvent.setup>) => {
    await user.click(await screen.findByRole('button', { name: 'Cambiar el nivel de Portátil' }));
    return within(screen.getByRole('dialog'));
  };

  it('subirlo pide la contraseña y, si no es la buena, se queda para corregirla', async () => {
    const user = userEvent.setup();
    patch
      .mockRejectedValueOnce(failure(403, 'REAUTH_FAILED', 'x'))
      .mockResolvedValueOnce({ data: { key: { ...key, autonomy: 'propone' } } });
    show();
    const dialog = await openLevels(user);
    expect(dialog.queryByLabelText('Tu contraseña de Olympus')).toBeNull();
    await user.click(dialog.getByRole('radio', { name: /^Propone/ }));
    const raise = dialog.getByRole('button', { name: 'Subir el nivel' });
    expect(raise).toBeDisabled();
    await user.type(dialog.getByLabelText('Tu contraseña de Olympus'), 'mala');
    await user.click(raise);
    const password = dialog.getByLabelText('Tu contraseña de Olympus');
    await waitFor(() => expect(password).toHaveAccessibleDescription('Contraseña incorrecta'));
    expect(password).toHaveFocus();
    await user.clear(password);
    await user.type(password, 'buena');
    await user.click(raise);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(patch).toHaveBeenLastCalledWith('/account/read-keys/a1', {
      autonomy: 'propone',
      password: 'buena',
    });
    expect(screen.getByRole('listitem')).toHaveTextContent('Para un asistente: propone.');
    expect(screen.getByRole('status')).toHaveTextContent('Portátil');
  });

  it('bajarlo no la pide', async () => {
    const user = userEvent.setup();
    get.mockResolvedValue({ data: { keys: [{ ...key, autonomy: 'escribe' }] } });
    patch.mockResolvedValue({ data: { key: { ...key, autonomy: 'apunta' } } });
    show();
    const dialog = await openLevels(user);
    await user.click(dialog.getByRole('radio', { name: /^Apunta solo/ }));
    expect(dialog.queryByLabelText('Tu contraseña de Olympus')).toBeNull();
    await user.click(dialog.getByRole('button', { name: 'Bajar el nivel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(patch).toHaveBeenCalledWith('/account/read-keys/a1', { autonomy: 'apunta' });
  });

  it('si otra pantalla lo bajó mientras tanto, pide la contraseña que falta', async () => {
    const user = userEvent.setup();
    get.mockResolvedValue({ data: { keys: [{ ...key, autonomy: 'escribe' }] } });
    patch.mockRejectedValue(failure(400, 'PASSWORD_REQUIRED', 'x'));
    show();
    const dialog = await openLevels(user);
    await user.click(dialog.getByRole('radio', { name: /^Apunta solo/ }));
    await user.click(dialog.getByRole('button', { name: 'Bajar el nivel' }));
    expect(await dialog.findByLabelText('Tu contraseña de Olympus')).toHaveFocus();
  });

  it('la de Obsidian no tiene niveles', async () => {
    get.mockResolvedValue({ data: { keys: [{ ...key, purpose: 'obsidian' }] } });
    show();
    await screen.findByRole('listitem');
    expect(screen.queryByRole('button', { name: /Cambiar el nivel/ })).toBeNull();
  });
});
