/**
 * Vitest Test Setup for Frontend
 *
 * This file runs before each test suite to configure the test environment.
 */

// jest-dom adds custom matchers for asserting on DOM nodes.
import '@testing-library/jest-dom/vitest';

// Testing Library solo avanza los temporizadores falsos dentro de waitFor si existe el global
// `jest` (dom/dist/helpers.js, jestFakeTimersAreEnabled). Con Vitest se le da ese global sobre vi.
Object.defineProperty(globalThis, 'jest', {
  configurable: true,
  value: { advanceTimersByTime: (ms: number) => vi.advanceTimersByTime(ms) },
});

// Mock window.matchMedia (for components that use media queries)
Object.defineProperty(window, 'matchMedia', {
  writable: true,
  value: vi.fn().mockImplementation(query => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  })),
});

// Mock IntersectionObserver (for lazy loading components)
class MockIntersectionObserver {
  observe = vi.fn();
  disconnect = vi.fn();
  unobserve = vi.fn();
}

Object.defineProperty(window, 'IntersectionObserver', {
  writable: true,
  value: MockIntersectionObserver,
});

// Mock scrollTo
Object.defineProperty(window, 'scrollTo', {
  writable: true,
  value: vi.fn(),
});

// jsdom no mide texto. CodeMirror lo pide al desplazarse hasta lo que se acaba de insertar, y sin
// esto la prueba falla después de haber terminado.
Range.prototype.getClientRects ??= () => [] as unknown as DOMRectList;

// Suppress console.error for specific expected warnings
const originalError = console.error;
beforeAll(() => {
  console.error = (...args: unknown[]) => {
    // Suppress act() warnings that are expected in tests
    if (typeof args[0] === 'string' && args[0].includes('Warning: An update to')) {
      return;
    }
    originalError.call(console, ...args);
  };
});

afterAll(() => {
  console.error = originalError;
});
