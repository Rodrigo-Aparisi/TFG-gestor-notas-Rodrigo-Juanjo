import { beforeEach, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { readPerson } from '../../services/people';
import { useUserGroups } from '../useUserGroups';
const mockGet = vi.fn();
vi.mock('../../services/api', () => ({ __esModule: true, default: { get: () => mockGet() } }));
beforeEach(() => {
  mockGet.mockResolvedValue({ data: { groups: [] } });
});
it('no exporta handlers de subida sin grupo que la página no consume', async () => {
  const { result } = renderHook(() => useUserGroups());
  await waitFor(() => expect(result.current.loading).toBe(false));
  expect(mockGet).toHaveBeenCalledTimes(1);
  expect(result.current.error).toBeNull();
  expect(result.current).not.toHaveProperty('handleGroupImageUpload');
  expect(result.current).not.toHaveProperty('handleNoteImageUpload');
  expect(result.current).not.toHaveProperty('handleImageUpload');
  expect(result.current).not.toHaveProperty('handleDeleteNoteImage');
});

it('mientras se ve un grupo se sabe el nombre de sus miembros', async () => {
  const group = { id: 'g', name: 'Casa', members: [{ user_id: 'a1', username: 'ana' }] };
  mockGet.mockResolvedValue({ data: { groups: [group], notes: [] } });
  const { result, unmount } = renderHook(() => useUserGroups());
  await waitFor(() => expect(result.current.userGroups).toHaveLength(1));
  await act(() => result.current.selectGroup('g'));
  expect(readPerson('a1')).toMatchObject({ name: 'ana', known: true });
  unmount();
  expect(readPerson('a1').known).toBe(false);
});
