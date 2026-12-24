import { describe, expect, it } from 'vitest';
import { addition, topics, without } from '../joinNotes';

const join = (target: string, title: string, content: string) =>
  target + addition(target, { title, content });

describe('juntar una captura con una nota', () => {
  it('en un texto va al final, separada por una línea en blanco', () => {
    expect(join('Hola', '', 'Adiós')).toBe('Hola\n\nAdiós');
    expect(join('Hola\n', 'Título', 'Adiós')).toBe('Hola\n\nTítulo\nAdiós');
    expect(join('', '', 'Adiós')).toBe('Adiós');
  });

  it('en una lista de casillas entra como casilla', () => {
    expect(join('- [x] pan', '', 'leche')).toBe('- [x] pan\n- [ ] leche');
    expect(join('- [ ] pan\n', '', 'leche\nhuevos')).toBe('- [ ] pan\n- [ ] leche\n- [ ] huevos');
    expect(join('- [ ] pan', 'Receta', 'https://a.es/x')).toBe(
      '- [ ] pan\n- [ ] Receta https://a.es/x'
    );
  });

  it('en una lista de puntos entra como punto', () => {
    expect(join('* pan', '', 'leche')).toBe('* pan\n* leche');
  });

  it('no repite el título que puso Olympus', () => {
    expect(join('Hola', 'a.es', 'https://www.a.es/x')).toBe('Hola\n\nhttps://www.a.es/x');
    expect(join('Hola', 'Foto del 24 de diciembre', '')).toBe('Hola');
  });

  it('se deshace aunque se haya escrito algo después', () => {
    const added = addition('Hola', { title: '', content: 'Adiós' });
    expect(without(`Hola${added}`, added)).toBe('Hola');
    expect(without(`Hola${added}\nmás`, added)).toBe('Hola\nmás');
    expect(without('Hola', added)).toBeUndefined();
  });

  it('se queda con las palabras que dicen de qué va', () => {
    expect(topics('receta para esta tarta tarta de pan')).toEqual(['receta', 'tarta']);
  });
});
