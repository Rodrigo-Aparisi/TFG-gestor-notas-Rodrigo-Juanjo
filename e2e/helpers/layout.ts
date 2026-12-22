import { expect, Page } from '@playwright/test';

export const WIDTHS = [360, 390, 768, 820, 1024, 1280, 1366, 1440, 1920];

// La página recorta lo que sobra por los lados (overflow-x: hidden), así que el ancho total no
// delata nada: se mira cada elemento visible. Se admite 1 px por el redondeo.
export async function expectInsideScreen(page: Page, selector: string): Promise<void> {
  const { visible, outside } = await page.evaluate(sel => {
    const width = document.documentElement.clientWidth;
    const boxes = [...document.querySelectorAll(sel)]
      .map(el => ({ el, box: el.getBoundingClientRect() }))
      .filter(({ box }) => box.width > 0 && box.height > 0);
    return {
      visible: boxes.length,
      outside: boxes
        .filter(({ box }) => box.left < -1 || box.right > width + 1)
        .map(({ el, box }) => `${el.className || el.tagName}: ${box.left} a ${box.right}`),
    };
  }, selector);
  expect(visible, `no se ve ningún ${selector}`).toBeGreaterThan(0);
  expect(outside, `${selector} se sale de la pantalla`).toEqual([]);
}

// Cada elemento visible cabe dentro del contenedor que le toca
export async function expectInsideOf(page: Page, selector: string, container: string) {
  const { visible, outside } = await page.evaluate(
    ([sel, outer]) => {
      const boxes = [...document.querySelectorAll(`${outer} :is(${sel})`)]
        .map(el => ({
          el,
          box: el.getBoundingClientRect(),
          out: el.closest(outer)!.getBoundingClientRect(),
        }))
        .filter(({ box }) => box.width > 0 && box.height > 0);
      return {
        visible: boxes.length,
        outside: boxes
          .filter(
            ({ box, out }) =>
              box.left < out.left - 1 ||
              box.right > out.right + 1 ||
              box.top < out.top - 1 ||
              box.bottom > out.bottom + 1
          )
          .map(
            ({ el, box, out }) =>
              `${el.textContent || el.className}: ${box.left} a ${box.right} en ${out.left} a ${out.right}`
          ),
      };
    },
    [selector, container]
  );
  expect(visible, `no se ve ningún ${selector} en ${container}`).toBeGreaterThan(0);
  expect(outside, `${selector} se sale de ${container}`).toEqual([]);
}

// El texto visible no se sale por los lados de su contenedor. Una caja puede caber y su texto no.
export async function expectTextInsideOf(page: Page, container: string): Promise<void> {
  const { visible, outside } = await page.evaluate(outer => {
    const outside: string[] = [];
    let visible = 0;
    for (const el of document.querySelectorAll(outer)) {
      const out = el.getBoundingClientRect();
      const texts = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      while (texts.nextNode()) {
        const node = texts.currentNode;
        if (!node.textContent!.trim()) continue;
        if (getComputedStyle(node.parentElement!).textOverflow === 'ellipsis') continue;
        const range = document.createRange();
        range.selectNodeContents(node);
        for (const box of range.getClientRects()) {
          if (!box.width || !box.height) continue;
          visible++;
          if (box.left < out.left - 1 || box.right > out.right + 1)
            outside.push(`${node.textContent}: ${box.left} a ${box.right}, no ${out.right}`);
        }
      }
    }
    return { visible, outside };
  }, container);
  expect(visible, `no se ve texto en ${container}`).toBeGreaterThan(0);
  expect(outside, `hay texto que se sale de ${container}`).toEqual([]);
}

// Ningún par de elementos visibles se pisa. Uno dentro de otro no cuenta.
export async function expectNoOverlap(page: Page, selector: string): Promise<void> {
  const { visible, overlaps } = await page.evaluate(sel => {
    const items = [...document.querySelectorAll(sel)]
      .map(el => ({ el, box: el.getBoundingClientRect() }))
      .filter(({ box }) => box.width > 0 && box.height > 0);
    const name = (el: Element) => el.getAttribute('title') || el.textContent || el.className;
    const overlaps: string[] = [];
    items.forEach((a, i) =>
      items.slice(i + 1).forEach(b => {
        if (a.el.contains(b.el) || b.el.contains(a.el)) return;
        const x = Math.min(a.box.right, b.box.right) - Math.max(a.box.left, b.box.left);
        const y = Math.min(a.box.bottom, b.box.bottom) - Math.max(a.box.top, b.box.top);
        if (x > 1 && y > 1) overlaps.push(`${name(a.el)} con ${name(b.el)}`);
      })
    );
    return { visible: items.length, overlaps };
  }, selector);
  expect(visible, `hacen falta al menos dos ${selector}`).toBeGreaterThan(1);
  expect(overlaps, 'se pisan').toEqual([]);
}

// Contraste (WCAG) de cada texto visible con el fondo que tiene detrás. Los controles
// desactivados quedan fuera, como en la norma.
export async function lowContrastTexts(page: Page, selector: string, minimum = 4.5) {
  return page.evaluate(
    ([sel, min]) => {
      type Color = [number, number, number, number];
      const canvas = document.createElement('canvas').getContext('2d', {
        willReadFrequently: true,
      })!;
      const parse = (css: string): Color => {
        canvas.clearRect(0, 0, 1, 1);
        canvas.fillStyle = css;
        canvas.fillRect(0, 0, 1, 1);
        const [r, g, b, a] = canvas.getImageData(0, 0, 1, 1).data;
        return [r, g, b, a / 255];
      };
      const over = (top: Color, under: Color): Color => [
        ...([0, 1, 2].map(i => top[i] * top[3] + under[i] * (1 - top[3])) as [
          number,
          number,
          number,
        ]),
        1,
      ];
      const background = (el: Element | null): Color => {
        if (!el) return [255, 255, 255, 1];
        const own = parse(getComputedStyle(el).backgroundColor);
        return own[3] === 1 ? own : over(own, background(el.parentElement));
      };
      const luminance = (color: Color) => {
        const [r, g, b] = color.slice(0, 3).map(v => {
          const s = v / 255;
          return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      };
      return [...document.querySelectorAll(`${sel}, ${sel} *`)]
        .filter(el => {
          const ownText = [...el.childNodes].some(
            n => n.nodeType === Node.TEXT_NODE && n.textContent!.trim()
          );
          const typed = el instanceof HTMLInputElement && el.type !== 'checkbox' && el.value;
          return (ownText || typed) && !el.matches(':disabled') && el.getClientRects().length;
        })
        .map(el => {
          const under = background(el);
          const [a, b] = [
            luminance(over(parse(getComputedStyle(el).color), under)),
            luminance(under),
          ];
          const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
          return { text: el.textContent!.trim() || (el as HTMLInputElement).value, ratio };
        })
        .filter(({ ratio }) => ratio < (min as number))
        .map(({ text, ratio }) => `${text}: ${ratio.toFixed(2)}`);
    },
    [selector, minimum] as const
  );
}

// El aspecto de cada elemento de la página, para comparar la misma pantalla en dos momentos
export async function looks(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const PROPS = [
      'font-family font-size font-weight line-height letter-spacing text-align text-transform',
      'color background-color background-image border-radius box-shadow opacity display position',
      'border-top-width border-top-color border-left-width padding margin gap width height',
      'flex-direction justify-content align-items overflow z-index cursor transform',
    ]
      .join(' ')
      .split(' ');
    // Los testimonios de la portada cambian solos cada pocos segundos
    const all = [...document.querySelectorAll('.app *')].filter(
      el => !el.closest('.testimonials-section')
    );
    return all.map(el => {
      const style = getComputedStyle(el);
      const name = `${el.tagName.toLowerCase()}.${(el.getAttribute('class') || '').trim().replace(/\s+/g, '.')}`;
      return `${name} ${PROPS.map(prop => `${prop}:${style.getPropertyValue(prop)}`).join('; ')}`;
    });
  });
}

// Letras que no son Poppins, títulos finos y botones dorados con otro oro. Los iconos de fuente no cuentan.
export async function offStyle(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const found = new Set<string>();
    for (const el of document.querySelectorAll('body *')) {
      const box = el.getBoundingClientRect();
      if (!box.width || !box.height) continue;
      const style = getComputedStyle(el);
      const name = `${el.tagName.toLowerCase()}.${el.getAttribute('class') || ''}`;
      const ownText = [...el.childNodes].some(n => n.nodeType === 3 && n.textContent!.trim());
      if ((ownText || el.matches('input,textarea,select')) && !/^"?Poppins/.test(style.fontFamily))
        found.add(`${name}: letra ${style.fontFamily.slice(0, 40)}`);
      if (el.matches('h1, h2, h3') && Number(style.fontWeight) < 600)
        found.add(`${name}: título con peso ${style.fontWeight}`);
      const [r, g, b, a = 1] = (style.backgroundColor.match(/[\d.]+/g) || []).map(Number);
      const gold = a > 0.9 && r > 200 && g > 150 && g < 230 && b < 90;
      if (gold && el.matches('button, a') && style.backgroundColor !== 'rgb(255, 198, 0)')
        found.add(`${name}: fondo ${style.backgroundColor}`);
    }
    return [...found];
  });
}
