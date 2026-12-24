import { useEffect } from 'react';
import toast, { useToasterStore } from 'react-hot-toast';

/** Deja un solo aviso a la vista: el nuevo sustituye al anterior en vez de amontonarse. */
export function ToastLimit() {
  const { toasts } = useToasterStore();
  useEffect(() => {
    // El más reciente primero. La lista no basta: uno que vuelve con su mismo id conserva su sitio.
    toasts
      .filter(item => item.visible)
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(1)
      .forEach(item => toast.dismiss(item.id));
  }, [toasts]);
  return null;
}
