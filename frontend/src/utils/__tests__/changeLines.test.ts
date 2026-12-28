import { chosenText, placeChange } from '../changeLines';

const text = (...lines: string[]) => lines.join('\n');
/** Cada línea como se ve: `=` igual, `+`/`-` entra o sale, y entre paréntesis si está apagada. */
const seen = (base: string, proposed: string, current = base, read = true) =>
  placeChange(base, proposed, current, read)?.map(({ kind, rows, on }) => {
    const line = { same: '=', in: '+', out: '-' }[kind] + rows.join('/');
    return kind === 'same' || on ? line : `(${line})`;
  });
const accepted = (base: string, proposed: string, current = base) =>
  chosenText(placeChange(base, proposed, current, true)!, line => line.on);

it('sin cambios de la persona, aceptar todo deja justo lo propuesto', () => {
  const base = text('Compra', 'leche', 'pan');
  const proposed = text('Compra', '', 'leche entera', 'pan', 'huevos');
  expect(seen(base, proposed)).toContain('+/leche entera');
  for (const [from, to] of [
    [base, proposed],
    ['', 'uno'],
    ['uno', ''],
    [text('a', '', 'b'), text('b', '', 'a')],
    [text('a', 'a', 'a'), text('a', 'a')],
  ])
    expect(accepted(from, to)).toBe(to);
});

it('rechazar todas las líneas deja la nota como está', () => {
  const lines = placeChange(text('a', 'b'), text('a', 'c', 'd'), text('mío', 'a', 'b'), true)!;
  expect(chosenText(lines, () => false)).toBe(text('mío', 'a', 'b'));
});

it('lo que la persona escribió después se queda, y lo propuesto va a su sitio', () => {
  const base = text('leche', 'pan', 'fruta');
  const current = text('mío', 'leche', 'pan', 'también mío', 'fruta');
  expect(seen(base, text('leche', 'pan integral', 'fruta', 'huevos'), current)).toEqual([
    '=mío',
    '=leche',
    '-pan',
    '+pan integral',
    '=también mío',
    '=fruta',
    '+huevos',
  ]);
});

it('lo que ya no encaja sale apagado', () => {
  // La persona reescribió la línea que se quería cambiar.
  expect(
    seen(text('a', 'pan', 'b'), text('a', 'pan integral', 'b'), text('a', 'tostadas', 'b'))
  ).toEqual(['=a', '(+pan integral)', '=tostadas', '=b']);
  // Y aquí, todo lo que la rodeaba.
  expect(seen(text('a', 'b', 'c'), text('a', 'b', 'x', 'c'), text('otra', 'nota'))).toEqual([
    '(+x)',
    '=otra',
    '=nota',
  ]);
});

it('lo que la persona ya hizo por su cuenta no se propone otra vez', () => {
  expect(seen(text('a', 'b'), text('a', 'c'), text('a', 'c'))).toEqual(['=a', '=c']);
  expect(seen(text('a', 'b'), text('a', 'b', 'c'), text('a', 'b', 'c'))).toEqual([
    '=a',
    '=b',
    '=c',
  ]);
});

it('sin saber qué texto leyó, lo que saldría está apagado', () => {
  const now = text('leche', 'mío');
  expect(seen(now, text('leche', 'huevos'), now, false)).toEqual(['=leche', '(-mío)', '+huevos']);
});

it('una elección sigue valiendo al colocar el cambio sobre otro texto', () => {
  const ids = (current: string) =>
    placeChange(text('a', 'b'), text('a', 'c', 'd'), current, true)!
      .filter(line => line.kind !== 'same')
      .map(line => line.id);
  expect(ids(text('nuevo', 'a', 'b'))).toEqual(ids(text('a', 'b')));
});
