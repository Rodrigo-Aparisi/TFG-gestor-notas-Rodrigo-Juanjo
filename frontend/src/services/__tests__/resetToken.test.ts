import { beforeEach, expect, it } from 'vitest';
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

it('rechaza tokens duplicados y elimina todo el fragmento', () => {
  window.history.replaceState(null, '', '/reset-password#token=uno&token=dos');
  captureResetToken();
  expect(getResetToken()).toBe('');
  expect(window.location.hash).toBe('');
});
it('rechaza fragmento excesivo sin persistir ni dejar query', () => {
  window.history.replaceState(null, '', '/reset-password?origen=correo#token=' + 'a'.repeat(257));
  captureResetToken();
  expect(getResetToken()).toBe('');
  expect(window.location.hash).toBe('');
  expect(window.location.search).toBe('');
});
