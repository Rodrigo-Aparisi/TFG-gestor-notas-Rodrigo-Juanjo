import { RefObject, useEffect, useLayoutEffect } from 'react';

// La rejilla puede cambiar el ancho de la nota después de medir el texto: con otro ancho, otro alto
export function useResizeOnWidthChange(
  ref: RefObject<HTMLTextAreaElement>,
  resize?: (element: HTMLTextAreaElement) => void
) {
  useEffect(() => {
    const element = ref.current;
    if (!element || !resize || typeof ResizeObserver === 'undefined') return;
    let width = 0;
    const observer = new ResizeObserver(() => {
      if (element.clientWidth === width) return;
      width = element.clientWidth;
      resize(element);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref, resize]);
}

/**
 * Da a la caja el alto de su texto. Para medirlo hay que encogerla un instante: si con eso la página
 * se queda corta, el navegador la desplaza, así que se deja donde estaba.
 */
function fitHeight(element: HTMLTextAreaElement) {
  const page = document.body.scrollTop;
  const text = element.scrollTop;
  element.style.height = 'auto';
  element.style.height = `${element.scrollHeight}px`;
  element.scrollTop = text;
  if (document.body.scrollTop !== page) document.body.scrollTop = page;
}

export function useNoteTitle(ref: RefObject<HTMLTextAreaElement>, value: string, focused: boolean) {
  useLayoutEffect(() => {
    if (ref.current) fitHeight(ref.current);
  }, [ref, value, focused]);
  useResizeOnWidthChange(ref, fitHeight);
}
