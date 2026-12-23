import { RefObject, useEffect, useRef } from 'react';

/**
 * Al completar con el teclado la fila se va de su sitio y el foco se perdería: pasa a la que ocupa
 * su lugar.
 */
export function useKeepFocus(root: RefObject<HTMLElement | null>, selector: string) {
  const last = useRef<{ element: Element; index: number } | null>(null);
  useEffect(() => {
    const element = root.current;
    if (!element) return;
    const remember = (event: FocusEvent) => {
      const target = event.target as Element;
      const index = [...element.querySelectorAll(selector)].indexOf(target);
      last.current = index < 0 ? null : { element: target, index };
    };
    element.addEventListener('focusin', remember);
    return () => element.removeEventListener('focusin', remember);
  }, [root, selector]);
  useEffect(() => {
    if (!last.current || last.current.element.isConnected) return;
    const { index } = last.current;
    last.current = null;
    if (document.activeElement !== document.body) return;
    const left = root.current?.querySelectorAll<HTMLElement>(selector) ?? [];
    left[Math.min(index, left.length - 1)]?.focus();
  });
}
