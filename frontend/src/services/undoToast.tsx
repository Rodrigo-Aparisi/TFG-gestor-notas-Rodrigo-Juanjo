import toast from 'react-hot-toast';
import { isSessionClosedError, tokenStore } from './tokenStore';
import { getFriendlyErrorMessage } from '../utils/errorMessages';

const shown = new Set<string>();
/** Cuántos se han enseñado: dice si, mientras uno se deshacía, ha salido otro. */
let raised = 0;
/** Al cambiar la sesión, "Deshacer" ya no puede referirse a la cuenta que está dentro. */
tokenStore.subscribeClose(() => shown.forEach(id => toast.remove(id)));

interface UndoOptions {
  /** Uno por tipo de aviso: el nuevo sustituye al anterior. */
  id: string;
  text: string;
  /** Puede devolver lo que se dice al terminar bien. */
  undo: () => Promise<string | void>;
  /** Lo que se dice si no se pudo deshacer. */
  failed: string;
  /** Se llama al terminar, haya salido bien o mal, si la sesión sigue siendo la misma. */
  after?: () => void;
}

/** Un aviso con "Deshacer". */
export function undoToast({ id, text, undo, failed, after }: UndoOptions) {
  const epoch = tokenStore.epoch();
  shown.add(id);
  raised++;
  const run = async () => {
    toast.dismiss(id);
    if (epoch !== tokenStore.epoch()) return;
    const before = raised;
    try {
      const done = await undo();
      // Solo cabe un aviso: el de haber terminado no puede llevarse un "Deshacer" más nuevo.
      if (done && before === raised && epoch === tokenStore.epoch()) toast.success(done);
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
