import React, { useEffect, useId, useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { useLocation } from 'react-router-dom';
import { answerConfirm, cancelPendingConfirm, confirmStore } from '../utils/confirmDialog';
import '../styles/confirm.css';

/** Ir atrás o adelante con la pregunta abierta la cancela: era de la página anterior. */
export function CancelConfirmOnNavigation() {
  const { key } = useLocation();
  useEffect(() => cancelPendingConfirm(), [key]);
  return null;
}

export function ConfirmHost() {
  const question = useSyncExternalStore(confirmStore.subscribe, confirmStore.snapshot);
  const overlay = useRef<HTMLDivElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const accept = useRef<HTMLButtonElement>(null);
  const title = useId();
  const message = useId();

  useEffect(() => () => cancelPendingConfirm(), []);
  useLayoutEffect(() => {
    if (!question || !overlay.current) return;
    const root = overlay.current;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const initial = question.danger ? cancel.current : accept.current;
    const inactive = new Map<Element, boolean>();
    const lock = () => {
      for (const child of document.body.children) {
        if (child === root || inactive.has(child)) continue;
        inactive.set(child, child.hasAttribute('inert'));
        child.setAttribute('inert', '');
      }
    };
    const focus = (event: FocusEvent) => {
      if (!root.contains(event.target as Node)) initial?.focus();
    };
    const keydown = (event: KeyboardEvent) => {
      // La ventana de debajo no debe recibir Escape ni ningún otro atajo.
      event.stopImmediatePropagation();
      if (event.key === 'Escape') {
        event.preventDefault();
        answerConfirm(question, false);
      } else if (event.key === 'Tab') {
        event.preventDefault();
        const next = document.activeElement === cancel.current ? accept.current : cancel.current;
        next?.focus();
      }
    };
    lock();
    const observer = new MutationObserver(lock);
    observer.observe(document.body, { childList: true });
    window.addEventListener('keydown', keydown, true);
    window.addEventListener('focusin', focus, true);
    initial?.focus();
    return () => {
      observer.disconnect();
      window.removeEventListener('keydown', keydown, true);
      window.removeEventListener('focusin', focus, true);
      inactive.forEach((wasInactive, node) => {
        if (!wasInactive) node.removeAttribute('inert');
      });
      const target =
        previous?.isConnected &&
        !previous.closest('[inert], [hidden]') &&
        previous !== document.body
          ? previous
          : ([...document.querySelectorAll<HTMLElement>('[role="dialog"]')]
              .filter(node => !root.contains(node) && !node.closest('[inert]'))
              .at(-1) ?? document.querySelector<HTMLElement>('main, h1'));
      if (target) {
        if (!target.matches('button, input, textarea, select, a[href], [tabindex]'))
          target.tabIndex = -1;
        target.focus({ preventScroll: true });
      }
    };
  }, [question]);

  if (!question) return null;
  return createPortal(
    <div className="confirm-host" ref={overlay}>
      <div
        className="confirm-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby={title}
        aria-describedby={message}
      >
        <h2 id={title}>{question.title}</h2>
        <p id={message}>{question.message}</p>
        {question.items && (
          <ul className="confirm-items">
            {question.items.map((item, index) => (
              <li key={index}>{item}</li>
            ))}
          </ul>
        )}
        <div className="confirm-actions">
          <button
            ref={cancel}
            type="button"
            className={question.cancelText ? 'btn btn-primary' : 'btn'}
            onClick={() => answerConfirm(question, false)}
          >
            {question.cancelText ?? 'Cancelar'}
          </button>
          <button
            ref={accept}
            type="button"
            className={question.danger ? 'btn btn-danger' : 'btn btn-primary'}
            onClick={() => answerConfirm(question, true)}
          >
            {question.confirmText}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
