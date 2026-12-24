import { tokenStore } from '../services/tokenStore';

export interface ConfirmOptions {
  title: string;
  message: string;
  /** Lo que se perdería o cambiaría, uno por línea. */
  items?: string[];
  confirmText: string;
  /** Si seguir como se está es lo recomendable, dicho con sus palabras y como botón principal. */
  cancelText?: string;
  danger?: boolean;
}
interface PendingConfirm extends ConfirmOptions {
  epoch: number;
  resolve: (answer: boolean) => void;
}
let pending: PendingConfirm | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach(listener => listener());

export function confirmDialog(options: ConfirmOptions): Promise<boolean> {
  if (pending) return Promise.resolve(false);
  return new Promise(resolve => {
    pending = { ...options, epoch: tokenStore.epoch(), resolve };
    emit();
  });
}

export function answerConfirm(question: PendingConfirm, answer: boolean): void {
  if (pending !== question) return;
  pending = null;
  emit();
  question.resolve(answer && question.epoch === tokenStore.epoch());
}

export function cancelPendingConfirm(): void {
  if (pending) answerConfirm(pending, false);
}

export const confirmStore = {
  snapshot: () => pending,
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
};

tokenStore.subscribeClose(cancelPendingConfirm);
