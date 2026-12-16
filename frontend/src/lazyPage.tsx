import React, { lazy } from 'react';

// Tras un despliegue, una pestaña abierta puede pedir un fragmento que ya no existe. En vez de romper toda la
// aplicación, la página afectada muestra un aviso. No recarga sola: así no se pierde lo que el usuario no ha
// guardado. El botón recarga solo cuando el usuario lo pulsa.
export function StaleChunkNotice() {
  return (
    <div role="alert" className="stale-chunk-notice">
      <p>Hay una versión nueva de la aplicación. Guarda tus cambios y recarga la página.</p>
      <button type="button" onClick={() => window.location.reload()}>
        Recargar
      </button>
    </div>
  );
}

// Las páginas no reciben props.
export function lazyPage(load: () => Promise<{ default: React.ComponentType }>) {
  return lazy(() => load().catch(() => ({ default: StaleChunkNotice })));
}
