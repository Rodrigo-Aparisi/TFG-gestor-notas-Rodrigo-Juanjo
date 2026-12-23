import { useState, useCallback, useEffect, useRef, RefObject } from 'react';
import { confirmStore } from '../utils/confirmDialog';

const layers: { root: HTMLElement; priority: number }[] = [];
const topLayer = () =>
  layers.reduce<(typeof layers)[number] | undefined>(
    (top, layer) => (!top || layer.priority >= top.priority ? layer : top),
    undefined
  );

/**
 * Escape y Tab pertenecen solo a la capa superior. Las confirmaciones tienen su propio bloqueo.
 * Una capa no modal (`modal: false`) se cierra con Escape, pero deja usar el resto de la página.
 * Con `preferReturn`, al cerrar manda `returnFocus` y no el elemento que tenía el foco al abrir.
 */
export function useLayerFocus(
  ref: RefObject<HTMLElement>,
  active: boolean,
  onClose: () => void,
  priority = 1,
  returnFocus?: () => HTMLElement | null,
  { modal = true, preferReturn = false }: { modal?: boolean; preferReturn?: boolean } = {}
) {
  const close = useRef(onClose);
  close.current = onClose;
  const fallback = useRef(returnFocus);
  fallback.current = returnFocus;
  useEffect(() => {
    const root = ref.current;
    if (!active || !root) return;
    const previous = document.activeElement as HTMLElement | null;
    const layer = { root, priority };
    layers.push(layer);
    const owns = (target: Node | null) => {
      if (root.contains(target)) return true;
      const menu = target instanceof Element ? target.closest('[role="menu"]') : null;
      return (
        menu &&
        [...root.querySelectorAll('[aria-controls]')].some(
          button => button.getAttribute('aria-controls') === menu.id
        )
      );
    };
    const available = () =>
      [
        ...root.querySelectorAll<HTMLElement>(
          'button:not(:disabled), input:not(:disabled):not([type="hidden"]):not([type="file"]), textarea:not(:disabled), select:not(:disabled), a[href], [tabindex="0"]'
        ),
      ].filter(
        element =>
          !element.closest('[hidden], [inert]') && getComputedStyle(element).display !== 'none'
      );
    const focus = () =>
      (root.querySelector<HTMLElement>('[data-autofocus]') ?? available()[0] ?? root).focus({
        preventScroll: true,
      });
    const keydown = (event: KeyboardEvent) => {
      if (topLayer() !== layer || confirmStore.snapshot() || event.defaultPrevented) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopImmediatePropagation();
        close.current();
      } else if (modal && event.key === 'Tab') {
        const all = available();
        const index = all.indexOf(document.activeElement as HTMLElement);
        if (index < 0 || (event.shiftKey ? index === 0 : index === all.length - 1)) {
          event.preventDefault();
          (event.shiftKey ? all.at(-1) : all[0])?.focus();
        }
      }
    };
    const focusin = (event: FocusEvent) => {
      if (modal && topLayer() === layer && !confirmStore.snapshot() && !owns(event.target as Node))
        focus();
    };
    if (topLayer() === layer) focus();
    document.addEventListener('keydown', keydown);
    document.addEventListener('focusin', focusin);
    return () => {
      layers.splice(layers.indexOf(layer), 1);
      document.removeEventListener('keydown', keydown);
      document.removeEventListener('focusin', focusin);
      if (confirmStore.snapshot()) return;
      const now = document.activeElement;
      if (!modal && now && now !== document.body && !root.contains(now)) return;
      const target =
        (preferReturn && fallback.current?.()) ||
        (previous?.isConnected && previous !== document.body
          ? previous
          : (fallback.current?.() ?? document.querySelector<HTMLElement>('main, h1')));
      if (target && !target.closest('[inert]')) {
        if (!target.matches('button, input, textarea, select, a[href], [tabindex]'))
          target.tabIndex = -1;
        target.focus({ preventScroll: true });
      }
    };
  }, [ref, active, priority, modal, preferReturn]);
}

export function useUIEffects() {
  const [focusedNoteId, setFocusedNoteId] = useState<string | null>(null);
  const [sharingNoteId, setSharingNoteId] = useState<string | null>(null);
  const [isExpanded, setIsExpanded] = useState(false);
  const [isLoading, setIsLoading] = useState(false);

  const handleFocus = useCallback((id: string) => {
    setFocusedNoteId(id);
    document.body.style.overflow = 'hidden';
  }, []);

  const handleBlur = useCallback(() => {
    // Minimizar la nota también cierra su panel de compartir
    setSharingNoteId(null);
    setFocusedNoteId(null);
    document.body.style.overflow = '';
  }, []);

  const handleFocusIndicatorClick = useCallback(
    (event: React.MouseEvent, id: string) => {
      event.stopPropagation();
      if (focusedNoteId === id) {
        handleBlur();
      } else {
        handleFocus(id);
      }
    },
    [focusedNoteId, handleBlur, handleFocus]
  );

  // Restaurar overflow al desmontar para evitar que el scroll quede bloqueado
  useEffect(() => {
    return () => {
      document.body.style.overflow = '';
    };
  }, []);

  return {
    focusedNoteId,
    sharingNoteId,
    isExpanded,
    isLoading,
    setFocusedNoteId,
    setSharingNoteId,
    setIsExpanded,
    setIsLoading,
    handleFocus,
    handleBlur,
    handleFocusIndicatorClick,
  };
}
