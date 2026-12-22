import { useEffect } from 'react';
import toast, { useToasterStore } from 'react-hot-toast';

/** Deja un solo aviso a la vista: el nuevo sustituye al anterior en vez de amontonarse. */
export function ToastLimit() {
  const { toasts } = useToasterStore();
  useEffect(() => {
    // La lista llega con el aviso más reciente primero.
    toasts
      .filter(item => item.visible)
      .slice(1)
      .forEach(item => toast.dismiss(item.id));
  }, [toasts]);
  return null;
}
