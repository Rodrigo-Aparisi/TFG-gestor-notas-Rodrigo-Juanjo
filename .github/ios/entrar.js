// Solo para la prueba en el simulador: el flujo lo mete en la web ya compilada. Entra por el formulario de verdad y
// avisa por la consola, que Capacitor pasa al registro de la app. Los __X__ los rellena el flujo.
(() => {
  const di = texto => console.log(`PRUEBA_IOS ${texto}`);
  const c = window.Capacitor;
  di(
    `plataforma=${c?.getPlatform()} nativa=${c?.isNativePlatform()} origen=${window.location.origin}`
  );
  const escribe = (campo, valor) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(campo, valor);
    campo.dispatchEvent(new Event('input', { bubbles: true }));
  };
  if (window.location.pathname === '/') {
    window.location.replace('/login');
    return;
  }
  let enviado = false;
  let vista = false;
  let abierta = false;
  setInterval(() => {
    const form = document.querySelector('.form-box.login');
    const correo = form?.querySelector('input[name="email"]');
    const clave = form?.querySelector('input[name="password"]');
    if (!enviado && correo && clave) {
      enviado = true;
      escribe(correo, '__CORREO__');
      escribe(clave, '__CLAVE__');
      // React guarda lo escrito antes de que se pulse.
      setTimeout(() => form.querySelector('button[type="submit"]').click(), 500);
      di('formulario enviado');
    }
    if (
      !vista &&
      window.location.pathname === '/notes' &&
      document.body.innerText.includes('__NOTA__')
    ) {
      vista = true;
      const margen = getComputedStyle(document.querySelector('.app-signed'), '::before').height;
      di(`margen=${margen} cartel=${document.body.innerText.includes('Ten Olympus en tu móvil')}`);
      di('nota vista');
      // Da tiempo a la primera captura antes de abrir la nota.
      setTimeout(() => document.querySelector('.note-open').click(), 20000);
    }
    if (!abierta && document.querySelector('.note-editor-window')) {
      abierta = true;
      di('nota abierta');
    }
  }, 500);
})();
