import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useAuth } from '../../contexts/AuthContext';
import { useProfileImage } from '../useProfileImage';
import { useImageLoader } from '../useImageLoader';
import { tokenStore } from '../../services/tokenStore';
vi.mock('../../contexts/AuthContext', () => ({ useAuth: vi.fn() }));
let images: HTMLImageElement[];
function session(id: string, loading: boolean) {
  vi.mocked(useAuth).mockReturnValue({
    user: {
      id,
      username: id,
      email: id + '@example.test',
      profile_image: '/uploads/profile-images/' + id + '.png',
      created_at: new Date(0),
      updated_at: new Date(0),
    },
    loading,
    token: null,
    isAuthenticated: true,
    setUser: vi.fn(),
    setToken: vi.fn(),
    updateUserProfile: vi.fn(),
    logout: vi.fn().mockResolvedValue(undefined),
  });
}
beforeEach(() => {
  images = [];
  tokenStore.clear();
  session('uno', false);
  vi.stubGlobal('Image', function () {
    const image = document.createElement('img');
    images.push(image);
    return image;
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  document.querySelectorAll('[data-b7]').forEach(node => node.remove());
});
it('el perfil espera al bootstrap y retira la precarga al cerrar', () => {
  session('uno', true);
  const { result, rerender } = renderHook(() => useProfileImage());
  expect(images).toHaveLength(0);
  expect(result.current.profileImageUrl).toBeNull();
  session('uno', false);
  rerender();
  expect(images).toHaveLength(1);
  act(() => tokenStore.clear());
  expect(images[0].getAttribute('src')).toBeNull();
  expect(images[0].onload).toBeNull();
  expect(result.current.profileImageUrl).toBeNull();
});
it('cierra precargas y elementos privados sin retirar imágenes públicas', () => {
  const { result } = renderHook(() => useImageLoader('/note-images/uno.png'));
  const callback = images[0].onload;
  const privateImage = document.createElement('img');
  privateImage.dataset.b7 = '';
  privateImage.src = '/uploads/note-images/uno.png';
  document.body.appendChild(privateImage);
  const logo = document.createElement('img');
  logo.dataset.b7 = '';
  logo.src = '/sandalias_aladas.svg';
  document.body.appendChild(logo);
  act(() => {
    tokenStore.clear();
    callback?.call(images[0], new Event('load'));
  });
  expect(result.current.loaded).toBe(false);
  expect(images[0].getAttribute('src')).toBeNull();
  expect(privateImage.getAttribute('src')).toBeNull();
  expect(logo.getAttribute('src')).toBe('/sandalias_aladas.svg');
});
it('un callback de la cuenta anterior no marca como cargada la imagen nueva', () => {
  const { result, rerender } = renderHook(() => useProfileImage());
  const old = images[0];
  const callback = old.onload;
  session('dos', false);
  act(() => tokenStore.clear());
  rerender();
  expect(old.getAttribute('src')).toBeNull();
  act(() => {
    callback?.call(old, new Event('load'));
  });
  expect(result.current.imageLoaded).toBe(false);
  expect(result.current.profileImageUrl).toContain('/dos.png');
});
