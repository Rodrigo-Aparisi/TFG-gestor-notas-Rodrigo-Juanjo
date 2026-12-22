import { useState, useCallback, useEffect, useRef, RefObject } from 'react';
import { confirmStore } from '../utils/confirmDialog';
import { NotePosition } from '../types';
import { columnsFor } from '../utils/noteColumns';

const layers: { root: HTMLElement; priority: number }[] = [];
const topLayer = () =>
  layers.reduce<(typeof layers)[number] | undefined>(
    (top, layer) => (!top || layer.priority >= top.priority ? layer : top),
    undefined
  );

/** Escape y Tab pertenecen solo a la capa superior. Las confirmaciones tienen su propio bloqueo. */
export function useLayerFocus(
  ref: RefObject<HTMLElement>,
  active: boolean,
  onClose: () => void,
  priority = 1
) {
  const close = useRef(onClose);
  close.current = onClose;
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
      } else if (event.key === 'Tab') {
        const all = available();
        const index = all.indexOf(document.activeElement as HTMLElement);
        if (index < 0 || (event.shiftKey ? index === 0 : index === all.length - 1)) {
          event.preventDefault();
          (event.shiftKey ? all.at(-1) : all[0])?.focus();
        }
      }
    };
    const focusin = (event: FocusEvent) => {
      if (topLayer() === layer && !confirmStore.snapshot() && !owns(event.target as Node)) focus();
    };
    if (topLayer() === layer) focus();
    document.addEventListener('keydown', keydown);
    document.addEventListener('focusin', focusin);
    return () => {
      layers.splice(layers.indexOf(layer), 1);
      document.removeEventListener('keydown', keydown);
      document.removeEventListener('focusin', focusin);
      if (confirmStore.snapshot()) return;
      const target =
        previous?.isConnected && previous !== document.body
          ? previous
          : root.isConnected
            ? root.querySelector<HTMLElement>('.focus-indicator')
            : document.querySelector<HTMLElement>('main, h1');
      if (target && !target.closest('[inert]')) {
        if (!target.matches('button, input, textarea, select, a[href], [tabindex]'))
          target.tabIndex = -1;
        target.focus({ preventScroll: true });
      }
    };
  }, [ref, active, priority]);
}

export function useUIEffects() {
  const [focusedNoteId, setFocusedNoteId] = useState<string | null>(null);
  const [sharingNoteId, setSharingNoteId] = useState<string | null>(null);
  const [isExpanded, setIsExpanded] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [notePositions, setNotePositions] = useState<{ [key: string]: NotePosition }>({});

  const getColumnPosition = useCallback((element: HTMLElement): 'left' | 'right' => {
    const columnIndex = Array.from(element.closest('.masonry-grid')?.children || []).findIndex(
      col => col.contains(element)
    );

    // En la mitad izquierda de las columnas, considerarlo 'left'
    return columnIndex < columnsFor(window.innerWidth) / 2 ? 'left' : 'right';
  }, []);

  const handleFocus = useCallback(
    (id: string, event: React.MouseEvent<HTMLDivElement>) => {
      const noteElement = event.currentTarget;
      const rect = noteElement.getBoundingClientRect();
      const columnPosition = getColumnPosition(noteElement);

      // Establecer las propiedades CSS iniciales
      noteElement.style.setProperty('--original-width', `${rect.width}px`);
      noteElement.style.setProperty('--original-height', `${rect.height}px`);
      noteElement.style.setProperty('--original-top', `${rect.top}px`);
      noteElement.style.setProperty('--original-left', `${rect.left}px`);

      setNotePositions(prev => ({
        ...prev,
        [id]: { rect, columnPosition },
      }));

      noteElement.classList.add('focusing');
      noteElement.setAttribute('data-column-position', columnPosition);

      // Usar requestAnimationFrame para asegurar que las propiedades CSS se apliquen
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          noteElement.classList.add('focused');
        });
      });

      setFocusedNoteId(id);
      document.body.style.overflow = 'hidden';
    },
    [getColumnPosition]
  );

  const handleBlur = useCallback(() => {
    const focusedNote = document.querySelector('.note-card.focused');
    if (focusedNote) {
      const id = focusedNoteId as string;
      const position = notePositions[id];

      if (position) {
        const element = focusedNote as HTMLElement;

        // Restaurar las propiedades originales
        element.style.setProperty('--original-width', `${position.rect.width}px`);
        element.style.setProperty('--original-height', `${position.rect.height}px`);
        element.style.setProperty('--original-top', `${position.rect.top}px`);
        element.style.setProperty('--original-left', `${position.rect.left}px`);

        element.classList.remove('focused');

        setTimeout(() => {
          element.classList.remove('focusing');
          element.removeAttribute('data-column-position');
          element.style.removeProperty('--original-width');
          element.style.removeProperty('--original-height');
          element.style.removeProperty('--original-top');
          element.style.removeProperty('--original-left');
        }, 300);
      }
    }

    // Resetear el sharingNoteId cuando se minimiza la nota
    setSharingNoteId(null);

    setFocusedNoteId(null);
    document.body.style.overflow = '';
  }, [focusedNoteId, notePositions]);

  const handleFocusIndicatorClick = useCallback(
    (event: React.MouseEvent, id: string) => {
      event.stopPropagation();
      if (focusedNoteId === id) {
        handleBlur();
      } else {
        setFocusedNoteId(id);
        document.body.style.overflow = 'hidden';
      }
    },
    [focusedNoteId, handleBlur]
  );

  // Limpiar posiciones cuando se quita el foco
  useEffect(() => {
    if (!focusedNoteId) {
      setNotePositions({});
    }
  }, [focusedNoteId]);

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
    notePositions,
    setFocusedNoteId,
    setSharingNoteId,
    setIsExpanded,
    setIsLoading,
    handleFocus,
    handleBlur,
    handleFocusIndicatorClick,
    getColumnPosition,
  };
}
