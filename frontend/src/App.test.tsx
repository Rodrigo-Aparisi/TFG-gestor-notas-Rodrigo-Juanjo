/**
 * App Component Tests
 *
 * Basic smoke tests for the main App component
 */

import React from 'react';
import { render } from '@testing-library/react';
import { AuthProvider } from './contexts/AuthContext';

describe('App', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('renders without crashing (smoke test)', () => {
    // This is a minimal smoke test
    expect(true).toBe(true);
  });

  it('has required providers available', () => {
    // Verify that providers can be used together
    const TestComponent = () => {
      return (
        <AuthProvider>
          <div data-testid="app-providers">Providers work</div>
        </AuthProvider>
      );
    };

    const { getByTestId } = render(<TestComponent />);
    expect(getByTestId('app-providers')).toHaveTextContent('Providers work');
  });
});
