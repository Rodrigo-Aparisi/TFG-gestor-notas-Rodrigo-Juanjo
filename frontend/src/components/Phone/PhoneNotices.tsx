import React, { useEffect, useRef } from 'react';
import toast from 'react-hot-toast';
import { usePhone } from '../../hooks/usePhone';
import { useOpenOwnNote } from '../../hooks/useOpenNote';
import type { PhoneStore } from '../../services/offline/store';
import { tokenStore } from '../../services/tokenStore';
import { changes, isClash } from './uploads';

const TOAST = 'phone-uploaded';
tokenStore.subscribeClose(() => toast.remove(TOAST));

/** Al subir lo que se hizo sin conexión, lo dice una vez, esté donde esté. */
export function PhoneNotices() {
  const { store, sync } = usePhone();
  const openNote = useOpenOwnNote();
  const open = useRef(openNote);
  useEffect(() => {
    open.current = openNote;
  });

  // Escucha a la subida y no a lo que se dibuja: una pasada rápida puede no llegar a pintarse.
  useEffect(() => {
    if (!store || !sync) return;
    const watched = new Set(store.pending().map(entry => entry.id));
    let ran = sync.state.running;
    const look = () => {
      const { reachable, running } = sync.state;
      if (!reachable) store.pending().forEach(entry => watched.add(entry.id));
      const finished = ran && !running;
      ran = running;
      if (finished && reachable && watched.size) tell(store, watched, id => open.current(id));
    };
    const stops = [store.subscribe(look), sync.subscribe(look)];
    return () => stops.forEach(stop => stop());
  }, [store, sync]);
  return null;
}

/** Dice cómo ha acabado lo que se esperaba, y deja de esperarlo. */
function tell(store: PhoneStore, watched: Set<string>, openNote: (id: string) => void) {
  let done = 0;
  let captured = 0;
  const clashes: string[] = [];
  watched.forEach(id => {
    const entry = store.entry(id);
    if (entry && !isClash(entry)) return;
    watched.delete(id);
    if (entry) clashes.push(id);
    else {
      done += 1;
      if (store.note(id)?.inbox) captured += 1;
    }
  });
  const left = store.pending().length;
  if (clashes.length) {
    const what =
      clashes.length === 1
        ? 'Una nota cambió en dos sitios'
        : `${clashes.length} notas cambiaron en dos sitios`;
    toast(
      <span className="undo-toast">
        {done && left === clashes.length ? `Lo demás está subido. ${what}` : what}
        <button
          type="button"
          onClick={() => {
            toast.dismiss(TOAST);
            openNote(clashes[0]);
          }}
        >
          Verla
        </button>
      </span>,
      { id: TOAST, duration: 8000, style: { maxWidth: 'min(26rem, calc(100vw - 1rem))' } }
    );
  } else if (done) {
    const text =
      captured === done
        ? `${done} ${done === 1 ? 'captura subida' : 'capturas subidas'}`
        : `${changes(done)} ${done === 1 ? 'subido' : 'subidos'}`;
    toast.success(left ? text : `${text}. Todo al día`, { id: TOAST });
  }
}
