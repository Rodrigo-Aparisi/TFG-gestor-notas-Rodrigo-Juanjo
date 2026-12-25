/** Lo que el puente nativo de Capacitor deja en la página antes de que arranque la web. */
type WithCapacitor = { Capacitor?: { isNativePlatform?: () => boolean } };

/** Si esto es la app de iPhone y no el navegador. */
export const isNativeApp = (): boolean =>
  (globalThis as WithCapacitor).Capacitor?.isNativePlatform?.() === true;

/**
 * En la app la web llega hasta los bordes, también bajo el reloj: así el CSS sabe cuánto ocupan
 * (`env(safe-area-inset-*)`). En el navegador no se toca, y esas medidas siguen a cero.
 */
export const fillScreen = () => {
  const viewport = document.querySelector<HTMLMetaElement>('meta[name="viewport"]');
  if (viewport && isNativeApp()) viewport.content += ', viewport-fit=cover';
};

/**
 * Como la web instalada (`start_url` de manifest.json): la app abre en las notas, no en la portada. Se hace
 * aquí porque `appStartPath` de Capacitor solo admite un fichero que exista, no una ruta de la web.
 */
export const openInNotes = () => {
  if (isNativeApp() && window.location.pathname === '/')
    window.history.replaceState(null, '', '/notes');
};
