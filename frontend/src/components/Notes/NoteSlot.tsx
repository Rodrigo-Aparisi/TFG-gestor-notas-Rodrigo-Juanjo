import { Component, createRef, ReactNode } from 'react';

interface NoteSlotProps {
  enlarged: boolean;
  children: ReactNode;
}

/**
 * El sitio de una nota en la lista. La nota ampliada sale del flujo (position: fixed); si su sitio
 * se cerrase, las demás subirían detrás y la página perdería altura, y al cerrarla ya no estarías
 * donde estabas. Es una clase porque el alto hay que medirlo antes de que React cambie el DOM.
 */
export default class NoteSlot extends Component<NoteSlotProps> {
  private slot = createRef<HTMLDivElement>();

  getSnapshotBeforeUpdate(previous: NoteSlotProps): number | null {
    if (previous.enlarged || !this.props.enlarged) return null;
    return this.slot.current?.getBoundingClientRect().height ?? null;
  }

  componentDidUpdate(_: NoteSlotProps, __: unknown, height: number | null) {
    const style = this.slot.current?.style;
    // Si aún se deslizaba (ListMotion), la ampliada se colocaría respecto a su hueco y no a la pantalla
    if (this.props.enlarged) this.slot.current?.getAnimations?.().forEach(a => a.cancel());
    if (height !== null) style?.setProperty('height', `${height}px`);
    else if (!this.props.enlarged) style?.removeProperty('height');
  }

  render() {
    return (
      <div ref={this.slot} className="note-slot">
        {this.props.children}
      </div>
    );
  }
}
