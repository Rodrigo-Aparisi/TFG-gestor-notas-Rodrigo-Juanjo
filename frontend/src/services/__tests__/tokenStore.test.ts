import { tokenStore } from '../tokenStore';

describe('tokenStore', () => {
  afterEach(() => tokenStore.clear());

  it('returns null when no token is set', () => {
    expect(tokenStore.get()).toBeNull();
  });

  it('stores and returns the access token', () => {
    tokenStore.set('abc.def.ghi');
    expect(tokenStore.get()).toBe('abc.def.ghi');
  });

  it('clears the token', () => {
    tokenStore.set('abc.def.ghi');
    tokenStore.clear();
    expect(tokenStore.get()).toBeNull();
  });

  // Un refresh compara la época al empezar y al terminar: si cambió, la sesión se cerró.
  it('moves to a new session epoch every time the token is cleared', () => {
    const before = tokenStore.epoch();
    tokenStore.set('abc.def.ghi');
    expect(tokenStore.epoch()).toBe(before);
    tokenStore.clear();
    expect(tokenStore.epoch()).not.toBe(before);
  });

  it('does not persist the token in localStorage', () => {
    tokenStore.set('secret-token');
    expect(localStorage.getItem('token')).toBeNull();
  });
});
