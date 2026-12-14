export interface PrintOptions {
  author?: string;
  images?: string[];
  imageBaseUrl?: string;
}
const imagePath =
  /^\/(?:note-images|uploads\/note-images|uploads\/group-note-images)\/[A-Za-z0-9_-][A-Za-z0-9_.-]*$/;
export function localImagePath(value: string): string {
  if (/[\\%"'<>\s]/.test(value) || value.includes('..') || value.startsWith('//')) {
    throw new Error('Imagen no permitida');
  }
  const url = new URL(value, window.location.origin);
  if (
    url.origin !== window.location.origin ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    !imagePath.test(url.pathname)
  ) {
    throw new Error('Imagen no permitida');
  }
  return url.pathname;
}
function appendText(doc: Document, parent: HTMLElement, value: string): void {
  const pattern = /(\*\*[^*\n]+\*\*|__[^_\n]+__|\*[^*\n]+\*|\n)/g;
  let previous = 0;
  for (const match of value.matchAll(pattern)) {
    parent.appendChild(doc.createTextNode(value.slice(previous, match.index)));
    const part = match[0];
    if (part === '\n') parent.appendChild(doc.createElement('br'));
    else {
      const double = part.startsWith('**') || part.startsWith('__');
      const tag = part.startsWith('**') ? 'strong' : part.startsWith('__') ? 'u' : 'em';
      const element = doc.createElement(tag);
      element.textContent = part.slice(double ? 2 : 1, double ? -2 : -1);
      parent.appendChild(element);
    }
    previous = (match.index ?? 0) + part.length;
  }
  parent.appendChild(doc.createTextNode(value.slice(previous)));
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
  titleNode.textContent = title;
  doc.head.appendChild(titleNode);
  const style = doc.createElement('style');
  style.textContent =
    'body{font-family:Arial,sans-serif;line-height:1.6;margin:20px;color:#333}img{max-width:100%;height:auto}h1{border-bottom:1px solid #ddd}';
  doc.head.appendChild(style);
  const heading = doc.createElement('h1');
  heading.textContent = title;
  doc.body.appendChild(heading);
  if (options.author) {
    const author = doc.createElement('p');
    author.textContent = 'Por: ' + options.author;
    doc.body.appendChild(author);
  }
  const body = doc.createElement('div');
  appendText(doc, body, content);
  doc.body.appendChild(body);
  const images: { image: HTMLImageElement; url: string }[] = [];
  let rejected = 0;
  for (const value of options.images ?? []) {
    try {
      const url = localImagePath(value);
      const image = doc.createElement('img');
      image.alt = 'Imagen adjunta';
      doc.body.appendChild(image);
      images.push({ image, url });
    } catch {
      rejected += 1;
    }
  }
  return { images, rejected };
}
export function waitForImage(
  image: HTMLImageElement,
  url: string,
  signal: AbortSignal
): Promise<boolean> {
  return new Promise(resolve => {
    let timer: ReturnType<typeof setTimeout>;
    const finish = (ok: boolean) => {
      clearTimeout(timer);
      image.removeEventListener('load', loaded);
      image.removeEventListener('error', failed);
      signal.removeEventListener('abort', failed);
      if (!ok) image.removeAttribute('src');
      resolve(ok);
    };
    const loaded = () => finish(true);
    const failed = () => finish(false);
    timer = setTimeout(failed, 10000);
    image.addEventListener('load', loaded, { once: true });
    image.addEventListener('error', failed, { once: true });
    signal.addEventListener('abort', failed, { once: true });
    if (signal.aborted) {
      failed();
      return;
    }
    image.src = url;
    if (image.complete) finish(image.naturalWidth > 0);
  });
}
