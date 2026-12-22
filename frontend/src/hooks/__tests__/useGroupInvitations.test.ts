import toast from 'react-hot-toast';
import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, it, expect, vi } from 'vitest';
import { useGroupInvitations } from '../useGroupInvitations';
import { groupInvitations, invitationMessage } from '../../services/groupInvitations';
vi.mock('../../services/groupInvitations', () => ({
  groupInvitations: { incoming: vi.fn(), managed: vi.fn(), answer: vi.fn(), revoke: vi.fn() },
  invitationMessage: vi.fn(),
}));
const accepted = vi.fn();
const item = {
  id: 'i',
  group_id: 'g',
  group_name: 'Grupo',
  state: 'pendiente' as const,
  created_at: '2030-01-01',
  expires_at: '2030-01-08',
};
beforeEach(() => {
  vi.mocked(groupInvitations.incoming).mockResolvedValue([item]);
  vi.mocked(groupInvitations.managed).mockResolvedValue([item]);
  vi.mocked(groupInvitations.answer).mockResolvedValue(undefined);
  vi.mocked(groupInvitations.revoke).mockResolvedValue(undefined);
  accepted.mockResolvedValue(undefined);
  vi.mocked(invitationMessage).mockReturnValue('No se pudo completar la invitación');
});
it('carga entrantes y pendientes solo para gestores', async () => {
  const { result } = renderHook(() => useGroupInvitations('u', 'g', false, accepted));
  await waitFor(() => expect(result.current.incoming).toHaveLength(1));
  expect(groupInvitations.managed).not.toHaveBeenCalled();
});
it('aceptar recarga grupos después de la respuesta', async () => {
  const { result } = renderHook(() => useGroupInvitations('u', 'g', true, accepted));
  await waitFor(() => expect(result.current.managed).toHaveLength(1));
  await act(async () => {
    await result.current.answer('i', 'accept');
  });
  expect(groupInvitations.answer).toHaveBeenCalledWith('i', 'accept', expect.any(AbortSignal));
  expect(accepted).toHaveBeenCalledOnce();
});
it('rechazar y revocar no simulan una membresía', async () => {
  const { result } = renderHook(() => useGroupInvitations('u', 'g', true, accepted));
  await waitFor(() => expect(result.current.managed).toHaveLength(1));
  await act(async () => {
    await result.current.answer('i', 'reject');
  });
  await waitFor(() => expect(result.current.busy).toBe(false));
  await act(async () => {
    await result.current.revoke('i');
  });
  expect(groupInvitations.revoke).toHaveBeenCalledWith('g', 'i', expect.any(AbortSignal));
  expect(accepted).not.toHaveBeenCalled();
});
it('una respuesta de la identidad anterior no repuebla la bandeja', async () => {
  let finish: (value: (typeof item)[]) => void = () => {};
  vi.mocked(groupInvitations.incoming).mockImplementationOnce(
    () =>
      new Promise(resolve => {
        finish = resolve;
      })
  );
  const { result, rerender } = renderHook(
    ({ actor }) => useGroupInvitations(actor, undefined, false, accepted),
    { initialProps: { actor: 'u' } }
  );
  vi.mocked(groupInvitations.incoming).mockResolvedValue([]);
  rerender({ actor: 'v' });
  await act(async () => {
    finish([item]);
  });
  await waitFor(() => expect(result.current.incoming).toEqual([]));
});
it.each([
  ['accept', 'Has entrado en el grupo Grupo'],
  ['reject', 'Invitación rechazada'],
  ['revoke', 'Invitación retirada'],
] as const)('%s confirma que se ha hecho', async (action, message) => {
  const success = vi.spyOn(toast, 'success').mockReturnValue('');
  const { result } = renderHook(() => useGroupInvitations('u', 'g', true, accepted));
  await waitFor(() => expect(result.current.managed).toHaveLength(1));
  await act(async () => {
    if (action === 'revoke') await result.current.revoke('i');
    else await result.current.answer('i', action);
  });
  expect(success).toHaveBeenCalledExactlyOnceWith(message);
  success.mockRestore();
});
it('si no cargan las invitaciones no habla de completar una', async () => {
  vi.mocked(groupInvitations.incoming).mockRejectedValueOnce(new Error('x'));
  vi.mocked(invitationMessage).mockImplementation((_e, fallback) => fallback ?? '');
  const { result } = renderHook(() => useGroupInvitations('u', 'g', true, accepted));
  await waitFor(() => expect(result.current.error).toBe('No se pudieron cargar las invitaciones'));
});
