import { beforeEach, expect, it, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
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
  expect(result.current).not.toHaveProperty('handleDeleteImage');
  expect(result.current).not.toHaveProperty('handleDeleteNoteImage');
});
