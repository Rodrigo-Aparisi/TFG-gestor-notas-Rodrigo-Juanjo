import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { PrivateImage } from '../PrivateImage';
import { useAuth } from '../../contexts/AuthContext';
import { recoverMedia } from '../../services/mediaRecovery';
import { tokenStore } from '../../services/tokenStore';
import { exportAsPDF } from '../../utils/exportHelpers';
vi.mock('../../contexts/AuthContext', () => ({ useAuth: vi.fn() }));
vi.mock('../../services/mediaRecovery', () => ({ recoverMedia: vi.fn() }));
const url =
  '/api/media/notes/11111111-1111-4111-8111-111111111111/attachments/22222222-2222-4222-8222-222222222222';
let loading: boolean;
beforeEach(() => {
  tokenStore.clear();
  tokenStore.set('synthetic-access');
  loading = false;
  vi.mocked(useAuth).mockImplementation(
    () => ({ loading, user: { id: 'u' }, isAuthenticated: true }) as ReturnType<typeof useAuth>
  );
  vi.mocked(recoverMedia).mockResolvedValue(false);
});
it('no monta imagen antes del arranque', () => {
  loading = true;
  const r = render(<PrivateImage src={url} alt="Privada" />);
  expect(screen.queryByAltText('Privada')).toBeNull();
  loading = false;
  r.rerender(<PrivateImage src={url} alt="Privada" />);
  expect(screen.getByAltText('Privada')).toHaveAttribute('src', url);
});
it('rechaza origen absoluto, query y path histórico', () => {
  for (const src of ['https://otro.test/a.png', url + '?x=1', '/uploads/a.png']) {
    const r = render(<PrivateImage src={src} alt="Privada" />);
    expect(screen.queryByAltText('Privada')).toBeNull();
    r.unmount();
  }
});
it('marca loaded solo al completar el archivo', async () => {
  render(<PrivateImage src={url} alt="Privada" className="note-image" />);
  fireEvent.load(screen.getByAltText('Privada'));
  await waitFor(() => expect(screen.getByAltText('Privada')).toHaveClass('loaded'));
});
it('permiso denegado consulta una vez y muestra error', async () => {
  const view = render(<PrivateImage src={url} alt="Privada" />);
  fireEvent.error(screen.getByAltText('Privada'));
  await screen.findByText('Imagen no disponible');
  expect(recoverMedia).toHaveBeenCalledTimes(1);
  const next = url.replace('22222222', '33333333');
  view.rerender(<PrivateImage src={next} alt="Privada" />);
  await waitFor(() => expect(screen.getByAltText('Privada')).toHaveAttribute('src', next));
  fireEvent.load(screen.getByAltText('Privada'));
  await waitFor(() => expect(screen.getByAltText('Privada')).toHaveClass('loaded'));
  expect(recoverMedia).toHaveBeenCalledTimes(1);
});
it('tras renovar reintenta una sola vez', async () => {
  vi.mocked(recoverMedia).mockResolvedValue(true);
  render(<PrivateImage src={url} alt="Privada" />);
  const image = screen.getByAltText('Privada');
  fireEvent.error(image);
  await waitFor(() => expect(recoverMedia).toHaveBeenCalledTimes(1));
  await waitFor(() => expect(image).toHaveAttribute('src', url));
  fireEvent.error(image);
  await screen.findByText('Imagen no disponible');
  expect(recoverMedia).toHaveBeenCalledTimes(1);
});
it('logout desmonta imagen y cancela impresión pendiente', async () => {
  render(<PrivateImage src={url} alt="Privada" />);
  const pending = exportAsPDF('Sintético', 'Texto', { images: [url] });
  const frame = document.querySelector('iframe')!;
  const print = vi.spyOn(frame.contentWindow!, 'print').mockImplementation(() => {});
  act(() => tokenStore.clear());
  await pending;
  expect(screen.queryByAltText('Privada')).toBeNull();
  expect(document.querySelector('iframe')).toBeNull();
  expect(print).not.toHaveBeenCalled();
});
