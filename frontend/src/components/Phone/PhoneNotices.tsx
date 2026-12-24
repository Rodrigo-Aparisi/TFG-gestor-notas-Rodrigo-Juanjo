import React, { useEffect, useRef } from 'react';
import toast from 'react-hot-toast';
import { usePhone } from '../../hooks/usePhone';
import { useOpenOwnNote } from '../../hooks/useOpenNote';
import { tokenStore } from '../../services/tokenStore';
import { changes, isClash } from './uploads';

const TOAST = 'phone-uploaded';
tokenStore.subscribeClose(() => toast.remove(TOAST));

/** Al subir lo que se hizo sin conexión, lo dice una vez, esté donde esté. */
export function PhoneNotices() {
  const { store, progress, notes } = usePhone();
  const openNote = useOpenOwnNote();
  const watched = useRef(new Set<string>());
  const ran = useRef(false);
  const online = !!progress?.reachable;
  const running = !!progress?.running;

  useEffect(() => {
    watched.current = new Set(store?.pending().map(entry => entry.id));
    ran.current = false;
  }, [store]);
  useEffect(() => {
    if (store && !online) store.pending().forEach(entry => watched.current.add(entry.id));
  }, [store, online, notes]);
  useEffect(() => {
    const finished = ran.current && !running;
    ran.current = running;
    if (!store || !finished || !online || !watched.current.size) return;
    let done = 0;
    const clashes: string[] = [];
    watched.current.forEach(id => {
      const entry = store.entry(id);
      if (entry && !isClash(entry)) return;
      watched.current.delete(id);
      if (entry) clashes.push(id);
      else done += 1;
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
      const text = `${changes(done)} ${done === 1 ? 'subido' : 'subidos'}`;
      toast.success(left ? text : `${text}. Todo al día`, { id: TOAST });
    }
  }, [store, online, running, openNote]);
  return null;
}
