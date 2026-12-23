import toast from 'react-hot-toast';
import { isSessionClosedError, tokenStore } from './tokenStore';
import { getFriendlyErrorMessage } from '../utils/errorMessages';

const shown = new Set<string>();
/** Al cambiar la sesión, "Deshacer" ya no puede referirse a la cuenta que está dentro. */
tokenStore.subscribeClose(() => shown.forEach(id => toast.remove(id)));

interface UndoOptions {
  /** Uno por tipo de aviso: el nuevo sustituye al anterior. */
  id: string;
  text: string;
  undo: () => Promise<void>;
  /** Lo que se dice si no se pudo deshacer. */
  failed: string;
  /** Se llama al terminar, haya salido bien o mal, si la sesión sigue siendo la misma. */
  after?: () => void;
}

/** Un aviso con "Deshacer". */
export function undoToast({ id, text, undo, failed, after }: UndoOptions) {
  const epoch = tokenStore.epoch();
  shown.add(id);
  const run = async () => {
    toast.dismiss(id);
    if (epoch !== tokenStore.epoch()) return;
    try {
      await undo();
    } catch (error) {
      if (isSessionClosedError(error) || epoch !== tokenStore.epoch()) return;
      toast.error(getFriendlyErrorMessage(error, failed));
    }
    if (epoch === tokenStore.epoch()) after?.();
  };
  toast(
    <span className="undo-toast">
      {text}
      <button type="button" onClick={() => void run()}>
        Deshacer
      </button>
    </span>,
    { id, duration: 8000, style: { maxWidth: 'min(26rem, calc(100vw - 1rem))' } }
  );
}
