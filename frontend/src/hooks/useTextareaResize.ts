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

export function useTextareaResize() {
  const autoResizeTextarea = useCallback((element: HTMLTextAreaElement) => {
    if (!element) return;

    // Guarda la posición actual del scroll
    const scrollPos = element.scrollTop;

    // Resetea la altura para obtener la altura real del contenido
    element.style.height = 'auto';

    const isCreateNote = element.closest('.create-note');
    const parentNote = element.closest('.note-card');
    const isFocused = parentNote?.classList.contains('focused');

    if (isCreateNote) {
      // Para el textarea de crear nota
      element.style.height = 'auto';
      const newHeight = Math.min(element.scrollHeight, 200);
      element.style.height = `${newHeight}px`;
    } else if (isFocused) {
      // Para notas enfocadas
      element.style.height = 'auto';
      const maxHeight = Math.min(window.innerHeight * 0.6, element.scrollHeight);
      element.style.height = `${maxHeight}px`;
    } else {
      // Para notas normales
      element.style.height = 'auto';
      const newHeight = Math.min(element.scrollHeight, 500);
      element.style.height = `${newHeight}px`;
    }

    // Restaura la posición del scroll
    element.scrollTop = scrollPos;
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

const resizeTitle = (element: HTMLTextAreaElement) => {
  element.style.height = 'auto';
  element.style.height = `${element.scrollHeight}px`;
};
export function useNoteTitle(ref: RefObject<HTMLTextAreaElement>, value: string, focused: boolean) {
  useLayoutEffect(() => {
    if (ref.current) resizeTitle(ref.current);
  }, [ref, value, focused]);
  useResizeOnWidthChange(ref, resizeTitle);
}
