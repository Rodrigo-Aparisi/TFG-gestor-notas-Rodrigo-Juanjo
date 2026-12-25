// Solo para la prueba de iPhone, que corre el servidor en un Mac: ahí no existe /proc, y el servidor llega a las
// imágenes por /proc/self/fd (en producción es Linux). Cambia esas rutas por las de verdad. La memoria del proceso
// que abre las imágenes no se vigila aquí: eso lo cubren las pruebas del servidor.
const fs = require('fs');
const carpetas = new Map();
const deVerdad = ruta =>
  String(ruta).replace(/^\/proc\/self\/fd\/(\d+)/, (_, fd) => carpetas.get(Number(fd)));
const abre = fs.promises.open;
fs.promises.open = async (ruta, ...resto) => {
  const real = deVerdad(ruta);
  const abierto = await abre(real, ...resto);
  carpetas.set(abierto.fd, real === '/' ? '' : real);
  return abierto;
};
for (const nombre of ['mkdir', 'lstat', 'unlink']) {
  const original = fs.promises[nombre];
  fs.promises[nombre] = (ruta, ...resto) => original(deVerdad(ruta), ...resto);
}
const renombra = fs.promises.rename;
fs.promises.rename = (de, a) => renombra(deVerdad(de), deVerdad(a));
const lee = fs.readFileSync;
fs.readFileSync = (ruta, ...resto) =>
  /^\/proc\/\d+\/status$/.test(ruta) ? 'VmRSS: 0 kB' : lee(ruta, ...resto);
