import { Component, createRef, ReactNode } from 'react';

interface ListMotionProps {
  ids: string[];
  children: ReactNode;
}

type Places = Map<string, DOMRect>;

const sameNotes = (a: string[], b: string[]) => {
  if (a.length !== b.length) return false;
  const known = new Set(a);
  return b.every(id => known.has(id));
};

/**
 * Cuando las mismas notas cambian de orden, cada una se desliza de su sitio viejo al nuevo.
 * Se busca por id y no por elemento, porque Masonry vuelve a crear la tarjeta que cambia de columna.
 * Es una clase porque el sitio viejo hay que medirlo antes de que React cambie el DOM.
 */
export default class ListMotion extends Component<ListMotionProps> {
  private list = createRef<HTMLDivElement>();
  private running: Animation[] = [];

  private slots() {
    const cards = this.list.current?.querySelectorAll<HTMLElement>('[data-note-id]') ?? [];
    return [...cards].map(card => [card.dataset.noteId!, card.parentElement!] as const);
  }

  getSnapshotBeforeUpdate(previous: ListMotionProps): Places | null {
    const { ids } = this.props;
    if (previous.ids.every((id, i) => id === ids[i]) || !sameNotes(previous.ids, ids)) return null;
    // Sin animaciones en el navegador, la lista cambia de golpe
    if (!this.list.current?.animate) return null;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return null;
    return new Map(this.slots().map(([id, slot]) => [id, slot.getBoundingClientRect()]));
  }

  componentDidUpdate(previous: ListMotionProps, _: unknown, places: Places | null) {
    if (!places) return;
    this.running.forEach(animation => animation.cancel());
    // La que más sube es la que se ha editado: pasa por encima de las demás
    const { ids } = this.props;
    const climb = (id: string) => previous.ids.indexOf(id) - ids.indexOf(id);
    const first = ids.reduce((best, id) => (climb(id) > climb(best) ? id : best), ids[0]);
    const moves = this.slots().flatMap(([id, slot]) => {
      const from = places.get(id);
      const to = slot.getBoundingClientRect();
      const x = from ? from.left - to.left : 0;
      const y = from ? from.top - to.top : 0;
      // Una nota ampliada es fija respecto a la pantalla: mover su hueco la movería a ella
      if ((!x && !y) || slot.querySelector('.focused')) return [];
      return [{ slot, transform: `translate(${x}px, ${y}px)`, zIndex: id === first ? 2 : 1 }];
    });
    this.running = moves.map(({ slot, transform, zIndex }) =>
      slot.animate(
        [
          { transform, zIndex },
          { transform: 'none', zIndex },
        ],
        { duration: 300, easing: 'ease-out' }
      )
    );
  }

  render() {
    return <div ref={this.list}>{this.props.children}</div>;
  }
}
