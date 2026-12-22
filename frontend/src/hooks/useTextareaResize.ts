import { RefObject, useCallback, useEffect, useLayoutEffect } from 'react';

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
function fitHeight(element: HTMLTextAreaElement, max = Infinity) {
  const page = document.body.scrollTop;
  const text = element.scrollTop;
  element.style.height = 'auto';
  element.style.height = `${Math.min(element.scrollHeight, max)}px`;
  element.scrollTop = text;
  if (document.body.scrollTop !== page) document.body.scrollTop = page;
}

export function useTextareaResize() {
  const autoResizeTextarea = useCallback((element: HTMLTextAreaElement) => {
    if (!element) return;
    if (element.closest('.create-note')) fitHeight(element, 200);
    else if (element.closest('.note-card')?.classList.contains('focused'))
      fitHeight(element, window.innerHeight * 0.6);
    else fitHeight(element, 500);
  }, []);

  const resizeAllTextareas = useCallback(() => {
    const textareas = document.querySelectorAll('.note-card textarea:not(.note-title-input)');
    textareas.forEach(textarea => {
      autoResizeTextarea(textarea as HTMLTextAreaElement);
    });
  }, [autoResizeTextarea]);

  // Efecto para manejar el redimensionamiento de ventana
  useEffect(() => {
    window.addEventListener('resize', resizeAllTextareas);
    return () => {
      window.removeEventListener('resize', resizeAllTextareas);
    };
  }, [resizeAllTextareas]);

  return {
    autoResizeTextarea,
    resizeAllTextareas,
  };
}

const resizeTitle = (element: HTMLTextAreaElement) => fitHeight(element);

export function useNoteTitle(ref: RefObject<HTMLTextAreaElement>, value: string, focused: boolean) {
  useLayoutEffect(() => {
    if (ref.current) resizeTitle(ref.current);
  }, [ref, value, focused]);
  useResizeOnWidthChange(ref, resizeTitle);
}
