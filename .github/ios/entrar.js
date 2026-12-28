// Solo para la prueba en el simulador: el flujo lo mete en la web ya compilada. Entra por el formulario de verdad y
// avisa por la consola, que Capacitor pasa al registro de la app. Los __X__ los rellena el flujo.
(() => {
  const di = texto => console.log(`PRUEBA_IOS ${texto}`);
  const c = window.Capacitor;
  // Este guion corre antes que la web: la ruta se mira cuando ella ya ha arrancado.
  document.addEventListener('DOMContentLoaded', () =>
    di(
      `plataforma=${c?.getPlatform()} nativa=${c?.isNativePlatform()} origen=${window.location.origin} ruta=${window.location.pathname}`
    )
  );
  // Qué contesta el servidor a cada foto: si una no llega, aquí se ve por qué. 0 es que no hubo respuesta.
  const abre = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (metodo, url, ...resto) {
    if (/upload-image|\/attachments/.test(url)) {
      const inicio = Date.now();
      const ruta = String(url).replace(/^.*\/api|\?.*$/g, '');
      this.addEventListener('loadend', () =>
        di(`foto ${metodo} ${ruta} estado=${this.status} ms=${Date.now() - inicio}`)
      );
    }
    // La lista de notas solo se la da el servidor a una sesión que vale. La nota de la pantalla no lo prueba: puede
    // salir de la copia del teléfono.
    if (/\/api\/notes(\?|$)/.test(url) && String(metodo).toUpperCase() === 'GET') {
      this.addEventListener('loadend', () => {
        if (this.status !== 200 || contesta) return;
        contesta = true;
        di('servidor contesta a la sesion');
      });
    }
    return abre.call(this, metodo, url, ...resto);
  };
  const escribe = (campo, valor) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(campo, valor);
    campo.dispatchEvent(new Event('input', { bubbles: true }));
  };
  let contesta = false;
  let enviado = false;
  let vista = false;
  let foto = false;
  let abierta = false;
  let sinConexion = false;
  // Antes de que nada saque el teclado: abrir una nota ya puede hacerlo.
  const antes = window.innerHeight;
  setInterval(() => {
    const form = document.querySelector('.form-box.login');
    const correo = form?.querySelector('input[name="email"]');
    const clave = form?.querySelector('input[name="password"]');
    // Si en esta misma apertura ya se han visto las notas, es que alguien ha cerrado la sesión: no se vuelve a entrar.
    if (!enviado && !vista && correo && clave) {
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
      // Da tiempo a la primera captura antes de abrir la nota. Solo la primera vez: después la app la lleva
      // la prueba de compartir.
      if (!localStorage.getItem('prueba-ios')) {
        localStorage.setItem('prueba-ios', 'hecha');
        setTimeout(() => document.querySelector('.note-open').click(), 20000);
      }
    }
    // La foto de la nota la trae la web con la llave de la sesión: el servidor no la da a cualquiera.
    const miniatura = document.querySelector('img.note-thumb.loaded');
    if (!foto && vista && miniatura?.naturalWidth) {
      foto = true;
      di(`foto vista ${new URL(miniatura.src).protocol}`);
    }
    // La segunda vez que se abre la app el servidor está apagado: la nota sale de la copia del teléfono.
    if (vista && !sinConexion && document.body.innerText.includes('Sin conexión')) {
      sinConexion = true;
      di('sin conexion a la vista');
    }
    if (!abierta && document.querySelector('.note-editor-window')) {
      abierta = true;
      di('nota abierta');
      // Tras la segunda captura, escribir: las herramientas tienen que quedar encima del teclado.
      setTimeout(() => {
        document.querySelector('.note-editor-window .cm-content').focus();
        setTimeout(() => {
          const pie = document.querySelector('.note-editor-tools').getBoundingClientRect().bottom;
          di(
            `teclado encoge=${antes - window.innerHeight} pie=${Math.round(pie)} alto=${window.innerHeight}`
          );
        }, 3000);
      }, 20000);
    }
  }, 500);
})();
