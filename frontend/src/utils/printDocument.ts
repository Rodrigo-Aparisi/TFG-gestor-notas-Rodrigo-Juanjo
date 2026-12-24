import { viewableUrl } from './mediaDescriptor';
import { loadMediaImage } from './loadMediaImage';
import { readLine } from './noteMarkdown';
import { noteTitle } from './noteTitle';
export interface PrintOptions {
  author?: string;
  images?: string[];
}
export const localImagePath = viewableUrl;
function appendText(
  doc: Document,
  parent: HTMLElement,
  value: string,
  pictureOf: (id: string) => Node | undefined
): void {
  for (const source of value.split(/\r\n?|\n/)) {
    const { level, mark, parts } = readLine(source);
    const line = doc.createElement(level ? `h${level + 1}` : 'div');
    line.append(mark);
    for (const { text, bold, italic, image } of parts) {
      if (image) {
        const picture = pictureOf(image);
        if (picture) line.appendChild(picture);
        continue;
      }
      let node: Node = doc.createTextNode(text);
      for (const tag of [italic && 'em', bold && 'strong']) {
        if (!tag) continue;
        const element = doc.createElement(tag);
        element.appendChild(node);
        node = element;
      }
      line.appendChild(node);
    }
    if (!source) line.appendChild(doc.createElement('br'));
    parent.appendChild(line);
  }
}
export function buildPrintDocument(
  doc: Document,
  title: string,
  content: string,
  options: PrintOptions
) {
  doc.head.replaceChildren();
  doc.body.replaceChildren();
  const policy = doc.createElement('meta');
  policy.httpEquiv = 'Content-Security-Policy';
  policy.content =
    "default-src 'none'; script-src 'none'; connect-src 'none'; img-src 'self'; style-src 'unsafe-inline'; font-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'";
  doc.head.appendChild(policy);
  const titleNode = doc.createElement('title');
  titleNode.textContent = noteTitle({ title, content });
  doc.head.appendChild(titleNode);
  const style = doc.createElement('style');
  style.textContent =
    'body{font-family:Arial,sans-serif;line-height:1.6;margin:20px;color:#333}img{max-width:100%;height:auto}h1{border-bottom:1px solid #ddd}';
  doc.head.appendChild(style);
  if (title.trim()) {
    const heading = doc.createElement('h1');
    heading.textContent = title;
    doc.body.appendChild(heading);
  }
  if (options.author) {
    const author = doc.createElement('p');
    author.textContent = 'Por: ' + options.author;
    doc.body.appendChild(author);
  }
  const body = doc.createElement('div');
  body.style.whiteSpace = 'pre-wrap';
  const images: { image: HTMLImageElement; url: string }[] = [];
  const picture = (url: string) => {
    const image = doc.createElement('img');
    image.alt = 'Imagen adjunta';
    images.push({ image, url });
    return image;
  };
  // La dirección de una imagen termina en su id.
  const left = new Map<string, string>();
  const placed = new Map<string, string>();
  let rejected = 0;
  for (const value of options.images ?? []) {
    try {
      const url = localImagePath(value);
      left.set(url.slice(url.lastIndexOf('/') + 1).toLowerCase(), url);
    } catch {
      rejected += 1;
    }
  }
  appendText(doc, body, content, id => {
    const url = left.get(id) ?? placed.get(id);
    if (!url) return undefined;
    left.delete(id);
    placed.set(id, url);
    return picture(url);
  });
  doc.body.appendChild(body);
  // Las que no tienen sitio en el texto van al final.
  for (const url of left.values()) doc.body.appendChild(picture(url));
  return { images, rejected };
}
export const waitForImage = loadMediaImage;
