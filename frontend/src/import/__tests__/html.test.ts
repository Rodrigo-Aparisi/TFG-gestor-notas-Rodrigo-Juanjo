import { describe, expect, it, vi } from 'vitest';
import { htmlToText } from '../html';

const convert = (html: string) => htmlToText(html).text;

describe('htmlToText', () => {
  it('pasa a la escritura de la app lo que la app entiende', () => {
    expect(
      convert(
        '<h1><b>Uno</b></h1><h4>Dos</h4><div>Con <b>negrita </b>y <i>cursiva</i>, <u>raya</u>.</div>' +
          '<div><br/></div><div>Fin<br>otra</div>'
      )
    ).toBe('# Uno\n### Dos\nCon **negrita** y *cursiva*, raya.\n\nFin\notra');
  });

  it('listas, números y casillas, con las anidadas dentro', () => {
    expect(
      convert(
        '<ul><li>a<ul><li>b</li></ul></li><ol><li><div>c</div></li><li>d</li></ol></ul>' +
          '<ul style="--en-todo:true;"><li style="--en-checked:true;"><div> hecho</div></li>' +
          '<li style="--en-checked:false;">no</li></ul><div><en-todo checked="true"/>suelta</div>' +
          '<ul><li><i><en-todo/></i>otra</li></ul>'
      )
    ).toBe('- a\n  - b\n  1. c\n  2. d\n- [x] hecho\n- [ ] no\n- [x] suelta\n- [ ] otra');
  });

  it('las tablas quedan legibles y los enlaces conservan la dirección', () => {
    expect(
      convert(
        '<table><tr><td>a</td><td><div>b</div></td></tr><tr><td>c</td><td>d</td></tr></table>' +
          '<a href="https://x.es/a">sitio</a> <a href="https://y.es">https://y.es</a>'
      )
    ).toBe('a | b\nc | d\nsitio (https://x.es/a) https://y.es');
  });

  it('nada del HTML se ejecuta ni se guarda', () => {
    const alarm = vi.fn();
    vi.stubGlobal('alarm', alarm);
    const text = convert(
      '<script>alarm()</script><style>p{}</style><img src=x onerror="alarm()">' +
        '<a href="javascript:alarm()">pulsa</a><p onclick="alarm()">hola</p>'
    );
    expect(text).toBe('pulsa\nhola');
    expect(alarm).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it('conserva los espacios del código', () => {
    expect(convert('<pre>a\n  b</pre>c')).toBe('a\n  b\nc');
  });
});
