import { imageFromBase64 } from './media';
import { LeftOut, SourceImage } from './types';

interface Look {
  bold: boolean;
  italic: boolean;
}
interface Run extends Look {
  text: string;
}
/** La lista en la que se está: cuánto entra y por qué número va. */
interface List {
  depth: number;
  tasks: boolean;
  next: number | undefined;
}

export interface HtmlExtras {
  /** Lo que va en el sitio de un elemento propio de la aplicación; `undefined` si no es suyo. */
  replace?(element: Element): string[] | undefined;
}

const BLOCKS = new Set(
  'address article aside blockquote center dd div dl dt en-note fieldset figcaption figure footer form header main nav p pre section table tbody thead tfoot'.split(
    ' '
  )
);
const SILENT = new Set(
  'script style head title template noscript iframe object embed svg math link meta select button textarea'.split(
    ' '
  )
);
const INDENT = '  ';
const inline = (text: string) => text.replace(/\s+/g, ' ');
const style = (element: Element) => element.getAttribute('style') ?? '';

/** Las marcas van pegadas al texto, con los espacios fuera: es como las entiende la app. */
function mark({ text, bold, italic }: Run): string {
  const sign = (bold ? '**' : '') + (italic ? '*' : '');
  const inside = text.trim();
  if (!sign || !inside) return text;
  const at = text.indexOf(inside);
  return text.slice(0, at) + sign + inside + sign + text.slice(at + inside.length);
}

/**
 * Pasa HTML a texto con la escritura de la app: títulos, listas, casillas, negrita y cursiva. Lo
 * demás se queda en su texto. El documento de DOMParser no ejecuta nada ni pide imágenes, y nunca
 * se pone en la página.
 */
export function htmlToText(
  html: string,
  { replace }: HtmlExtras = {}
): { text: string; images: SourceImage[]; leftOut: LeftOut[] } {
  const body = new DOMParser().parseFromString(html, 'text/html').body;
  const lines: string[] = [];
  const images: SourceImage[] = [];
  const leftOut: LeftOut[] = [];
  let prefix = '';
  let runs: Run[] = [];

  const written = () => runs.some(run => run.text.trim());
  const flush = () => {
    const merged: Run[] = [];
    for (const run of runs) {
      const last = merged[merged.length - 1];
      if (last && last.bold === run.bold && last.italic === run.italic) last.text += run.text;
      else merged.push({ ...run });
    }
    lines.push((prefix + merged.map(mark).join('')).trimEnd());
    // Lo que siga en el mismo punto de la lista va debajo de su texto.
    prefix = /^ */.exec(prefix)?.[0] ?? '';
    runs = [];
  };
  /** Termina la línea si hay algo escrito. */
  const close = () => {
    if (written()) flush();
    else runs = [];
  };
  const task = (done: boolean, look: Look) => {
    const sign = done ? '[x] ' : '[ ] ';
    if (written()) runs.push({ ...look, text: sign });
    else prefix = `${/^ */.exec(prefix)?.[0] ?? ''}- ${sign}`;
  };

  const children = (node: Node, look: Look, list?: List, raw = false) =>
    node.childNodes.forEach(child => walk(child, look, list, raw));

  const walk = (node: Node, look: Look, list: List | undefined, raw: boolean): void => {
    if (node.nodeType === Node.TEXT_NODE) {
      const text = node.nodeValue ?? '';
      if (raw) {
        text.split('\n').forEach((line, i) => {
          if (i) flush();
          runs.push({ ...look, text: line });
        });
      } else {
        const last = runs[runs.length - 1]?.text ?? ' ';
        const flat = inline(text);
        const piece = last.endsWith(' ') ? flat.trimStart() : flat;
        if (piece) runs.push({ ...look, text: piece });
      }
      return;
    }
    if (!(node instanceof Element)) return;
    const name = node.localName;
    if (SILENT.has(name)) return;
    const own = replace?.(node);
    if (own) {
      close();
      own.forEach(line => lines.push(prefix + line));
      return;
    }
    const css = style(node);
    const next: Look = {
      bold:
        look.bold ||
        name === 'b' ||
        name === 'strong' ||
        /font-weight:\s*(bold|[6-9]00)/i.test(css),
      italic: look.italic || name === 'i' || name === 'em' || /font-style:\s*italic/i.test(css),
    };

    if (name === 'br') return flush();
    if (name === 'hr') {
      close();
      lines.push('---');
    } else if (name === 'en-todo') {
      task(node.getAttribute('checked') === 'true', look);
      // En HTML no se cierra solo: lo que le sigue queda dentro.
      children(node, look, list, raw);
    } else if (/^h[1-6]$/.test(name)) {
      close();
      const inList = prefix.trim() !== '';
      if (!inList) prefix = `${'#'.repeat(Math.min(3, Number(name[1])))} `;
      const from = runs.length;
      children(node, { bold: false, italic: false }, list, raw);
      runs.slice(from).forEach(run => (run.bold = false));
      close();
      if (!inList) prefix = '';
    } else if (name === 'ul' || name === 'ol') {
      close();
      const before = prefix;
      children(node, next, {
        depth: list ? list.depth + 1 : 0,
        tasks: /--en-todo:\s*true/i.test(css),
        next: name === 'ol' ? Number(node.getAttribute('start')) || 1 : undefined,
      });
      close();
      prefix = /^ */.exec(before)?.[0] ?? '';
    } else if (name === 'li') {
      close();
      const { depth, tasks } = list ?? { depth: 0, tasks: false };
      const checked = /--en-checked:\s*(true|false)/i.exec(css)?.[1];
      const sign =
        list?.next !== undefined
          ? `${list.next++}. `
          : tasks || checked
            ? `- [${checked === 'true' ? 'x' : ' '}] `
            : '- ';
      prefix = INDENT.repeat(depth) + sign;
      children(node, next, list ?? { depth: 0, tasks: false, next: undefined }, raw);
      close();
      prefix = '';
    } else if (name === 'tr') {
      close();
      const cells = [...node.children].map(cell => {
        const inside = htmlToText(cell.innerHTML, { replace });
        images.push(...inside.images);
        leftOut.push(...inside.leftOut);
        return inline(inside.text).trim();
      });
      if (cells.some(Boolean)) lines.push(prefix + cells.join(' | '));
    } else if (name === 'a') {
      children(node, next, list, raw);
      const href = node.getAttribute('href') ?? '';
      const text = inline(node.textContent ?? '').trim();
      if (/^(https?|mailto):/i.test(href) && !text.includes(href.replace(/^mailto:/i, '')))
        runs.push({ ...next, text: text ? ` (${href})` : href });
    } else if (name === 'img') {
      const src = node.getAttribute('src') ?? '';
      const alt = node.getAttribute('alt') ?? '';
      const data = /^data:(image\/(?:png|jpeg|gif|webp));base64,/i.exec(src);
      if (/^https?:/i.test(src)) runs.push({ ...next, text: `${alt || 'Imagen'} (${src})` });
      else if (data)
        images.push(imageFromBase64(alt || 'Imagen', new Blob([src.slice(data[0].length)])));
      else if (src)
        leftOut.push({ name: alt || 'Imagen', reason: 'este tipo de imagen no se admite' });
    } else if (BLOCKS.has(name)) {
      close();
      children(node, next, list, raw || name === 'pre' || /--en-codeblock:\s*true/i.test(css));
      close();
    } else {
      children(node, next, list, raw);
    }
  };

  children(body, { bold: false, italic: false });
  close();
  return { text: lines.join('\n').trim(), images, leftOut };
}
