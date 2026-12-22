import { RefObject, useEffect, useRef } from 'react';
import { isEmptyDraft, type Draft } from '../utils/confirmDiscard';

/**
 * La caja de crear, abierta, tapa el orden y las primeras notas. Si está vacía se cierra al pulsar
 * o enfocar otra cosa; con algo escrito solo la cierran Cancelar, Escape o crear la nota.
 */
export function useCloseEmptyBox(
  ref: RefObject<HTMLElement>,
  open: boolean,
  draft: Draft,
  close: () => void
) {
  const latest = useRef(close);
  latest.current = close;
  const active = open && isEmptyDraft(draft);
  useEffect(() => {
    if (!active) return;
    const onOutside = ({ target }: Event) => {
      if (!(target instanceof Element) || ref.current?.contains(target)) return;
      // El menú de acciones de la propia caja se pinta fuera de ella
      if (target.closest('.floating-menu')) return;
      latest.current();
    };
    document.addEventListener('mousedown', onOutside);
    document.addEventListener('focusin', onOutside);
    return () => {
      document.removeEventListener('mousedown', onOutside);
      document.removeEventListener('focusin', onOutside);
    };
  }, [active, ref]);
}
