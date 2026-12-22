// Columnas de tarjetas según el ancho de la ventana, con 240 px por tarjeta como mínimo.
// Por encima de 768 px la barra de grupos ocupa 250; por debajo va encima de las notas, y por eso
// a 768 caben más columnas que a 820.
export const noteColumns: { default: number; [maxWidth: number]: number } = {
  default: 5,
  1604: 4,
  1349: 3,
  1094: 2,
  839: 1,
  768: 2,
  560: 1,
};

// Igual que react-masonry-css: manda el corte más pequeño que cubre ese ancho
export function columnsFor(width: number): number {
  const cut = Object.keys(noteColumns)
    .map(Number)
    .filter(maxWidth => width <= maxWidth)
    .sort((a, b) => a - b)[0];
  return cut === undefined ? noteColumns.default : noteColumns[cut];
}
