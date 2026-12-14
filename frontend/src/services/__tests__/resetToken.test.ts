import { beforeEach, expect, it } from '@jest/globals';
import { captureResetToken, getResetToken, clearResetToken } from '../resetToken';
beforeEach(() => clearResetToken());
it('captura antes del render y elimina el fragmento, también con StrictMode', () => {
  window.history.replaceState(null, '', '/reset-password#token=secreto');
  captureResetToken();
  captureResetToken();
  expect(window.location.hash).toBe('');
  expect(getResetToken()).toBe('secreto');
  clearResetToken();
  expect(getResetToken()).toBe('');
});
it('no interpreta el path antiguo como credencial', () => {
  window.history.replaceState(null, '', '/reset-password/secreto');
  captureResetToken();
  expect(getResetToken()).toBe('');
});
