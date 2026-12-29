import { stripScroll } from '../FolderStrip';

const strip = { scrollLeft: 0, width: 375 };

it('la carpeta que ya se ve entera no mueve la tira: «Hoy» sigue a la vista', () => {
  expect(stripScroll({ left: 190, width: 80 }, strip)).toBe(0);
});

it('la carpeta cortada por la derecha se trae al centro', () => {
  expect(stripScroll({ left: 340, width: 100 }, strip)).toBe(340 - (375 - 100) / 2);
});

it('la carpeta que quedó a la izquierda de lo que se ve vuelve a verse', () => {
  expect(stripScroll({ left: 60, width: 90 }, { scrollLeft: 300, width: 375 })).toBe(0);
});
