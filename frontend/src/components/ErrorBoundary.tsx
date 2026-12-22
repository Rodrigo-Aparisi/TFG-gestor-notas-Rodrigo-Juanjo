import React from 'react';

export default class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { failed: boolean }
> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (this.state.failed) {
      return (
        <main className="page-loader" role="alert">
          <h1>No se pudo mostrar la página</h1>
          <p>Recarga la página para volver a intentarlo.</p>
          <button type="button" onClick={() => window.location.reload()}>
            Recargar
          </button>
        </main>
      );
    }
    return this.props.children;
  }
}
