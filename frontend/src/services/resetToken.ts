let resetToken = '';

export function captureResetToken(): void {
  if (window.location.pathname !== '/reset-password' || !window.location.hash) return;
  const values = new URLSearchParams(window.location.hash.slice(1));
  const tokens = values.getAll('token');
  resetToken = tokens.length === 1 && tokens[0].length <= 256 ? tokens[0] : '';
  window.history.replaceState(window.history.state, '', window.location.pathname);
}

export const getResetToken = (): string => resetToken;
export const clearResetToken = (): void => {
  resetToken = '';
};
