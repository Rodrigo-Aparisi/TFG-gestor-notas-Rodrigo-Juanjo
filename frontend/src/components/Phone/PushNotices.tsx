import { useCallback, useEffect } from 'react';
import toast from 'react-hot-toast';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';
import { useReminderChanges } from '../../hooks/useReminderActions';
import { calendarService } from '../../services/api';
import { push } from '../../services/push';
import { tokenStore } from '../../services/tokenStore';
import { noticeAt } from '../Reminders/reminderDates';
import { changes } from './uploads';

const TOAST = 'push-uploaded';
tokenStore.subscribeClose(() => toast.remove(TOAST));

const worker = async () =>
  'serviceWorker' in navigator ? await navigator.serviceWorker.getRegistration('/') : undefined;

/** Lo pulsado en un aviso sin conexión sube al volver, y se dice una vez. */
async function upload() {
  const active = (await worker().catch(() => undefined))?.active;
  if (!active) return;
  const { port1, port2 } = new MessageChannel();
  port1.onmessage = ({ data }: MessageEvent<{ sent: number; waiting: number }>) => {
    port1.close();
    if (!data.sent) return;
    const done = `${changes(data.sent)} ${data.sent === 1 ? 'subido' : 'subidos'}`;
    toast.success(data.waiting ? done : `${done}. Todo al día`, { id: TOAST });
  };
  active.postMessage('subir-acciones', [port2]);
}

const TAG = 'recordatorio-';
/**
 * Lo resuelto o movido en otro aparato deja de estar en la pantalla de este. Se pregunta al
 * servidor: con la copia del teléfono se podría cerrar uno que sigue pendiente.
 */
async function clearResolved() {
  try {
    const registration = await worker();
    const shown = ((await registration?.getNotifications?.()) ?? []).filter(
      // Sin llave, espera a que suba lo que se pulsó sin conexión.
      ({ tag, data }) => tag.startsWith(TAG) && (data as { token?: string } | null)?.token
    );
    if (!shown.length) return;
    const { reminders, more } = await calendarService.getPending();
    const pending = new Map(reminders.map(reminder => [reminder.id, reminder]));
    for (const notification of shown) {
      const reminder = pending.get(notification.tag.slice(TAG.length));
      if (reminder ? noticeAt(reminder) > new Date() : !more) notification.close();
    }
  } catch {
    // Sin conexión se quedan como están: se mira al volver a la app.
  }
}

/** Lo que une los avisos con la app abierta, esté donde esté. */
export function PushNotices() {
  const { user, loading } = useAuth();
  const id = loading ? undefined : user?.id;
  const navigate = useNavigate();

  useEffect(() => {
    if (!id) return;
    const start = () => {
      void push.activate(id);
      void upload();
      void clearResolved();
    };
    const back = () => {
      if (document.visibilityState === 'visible') void clearResolved();
    };
    start();
    window.addEventListener('online', start);
    document.addEventListener('visibilitychange', back);
    return () => {
      window.removeEventListener('online', start);
      document.removeEventListener('visibilitychange', back);
    };
  }, [id]);

  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    const hear = ({ data }: MessageEvent<{ type?: string; url?: string } | null>) => {
      if (data?.type === 'reminders-changed') push.remindersChanged();
      // Solo direcciones de la propia app.
      if (data?.type === 'open' && /^\/(?!\/)/.test(data.url ?? '')) void navigate(data.url!);
    };
    navigator.serviceWorker.addEventListener('message', hear);
    return () => navigator.serviceWorker.removeEventListener('message', hear);
  }, [navigate]);

  useReminderChanges(useCallback(() => void clearResolved(), []));
  return null;
}
