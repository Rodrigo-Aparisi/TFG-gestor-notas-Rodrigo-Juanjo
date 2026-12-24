import React, { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { FaEllipsisV } from 'react-icons/fa';

export interface ActionMenuItem {
  label: string;
  /** Segunda línea, más pequeña: qué pasa al elegirla. */
  detail?: string;
  onSelect: () => void;
  danger?: boolean;
  disabled?: boolean;
  /** Casilla: al elegirla cambia y el menú sigue abierto. */
  checked?: boolean;
}

interface ActionMenuProps {
  /** Nombre del botón para lectores de pantalla y al pasar el ratón */
  label: string;
  /** Lo que hay elegido ahora: se añade al nombre del botón */
  chosen?: string;
  items: ActionMenuItem[];
  icon?: React.ReactNode;
  /** Lo que se lee encima de las acciones. */
  heading?: React.ReactNode;
}

const GAP = 4;

/** Botón que abre un menú de acciones. Se usa con ratón, con el dedo y con el teclado. */
export function ActionMenu({
  label,
  chosen,
  items,
  icon = <FaEllipsisV />,
  heading,
}: ActionMenuProps) {
  const [open, setOpen] = useState(false);
  const [place, setPlace] = useState({ top: 0, left: 0 });
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const menuId = useId();
  const name = chosen ? `${label}: ${chosen}` : label;

  const options = () =>
    Array.from(menu.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? []);

  const close = useCallback(() => {
    setOpen(false);
    button.current?.focus({ preventScroll: true });
  }, []);
  useEffect(() => {
    if (!open) return;
    const outside = (event: MouseEvent) => {
      if (
        !root.current?.contains(event.target as Node) &&
        !menu.current?.contains(event.target as Node)
      )
        close();
    };
    document.addEventListener('mousedown', outside);
    return () => document.removeEventListener('mousedown', outside);
  }, [open, close]);

  // El menú se coloca respecto a la pantalla: así no lo corta una lista que se desliza.
  useLayoutEffect(() => {
    if (!open || !button.current || !menu.current) return;
    const at = button.current.getBoundingClientRect();
    const { width, height } = menu.current.getBoundingClientRect();
    const below = at.bottom + GAP;
    setPlace({
      top: below + height > window.innerHeight ? Math.max(GAP, at.top - GAP - height) : below,
      left: Math.max(GAP, Math.min(at.right - width, window.innerWidth - width - GAP)),
    });
    options()[0]?.focus({ preventScroll: true });
  }, [open]);

  // Si el botón se mueve o se vuelve a la página anterior, el menú ya no está junto a lo que se ve.
  // Un desplazamiento que deja el botón donde estaba no lo cierra: enfocarlo ya provoca uno.
  useEffect(() => {
    if (!open) return;
    const at = button.current?.getBoundingClientRect();
    const scrolled = () => {
      const now = button.current?.getBoundingClientRect();
      if (now?.top !== at?.top || now?.left !== at?.left) close();
    };
    window.addEventListener('scroll', scrolled, true);
    window.addEventListener('resize', close);
    window.addEventListener('popstate', close);
    return () => {
      window.removeEventListener('scroll', scrolled, true);
      window.removeEventListener('resize', close);
      window.removeEventListener('popstate', close);
    };
  }, [open, close]);

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (!open) return;
    event.stopPropagation();
    if (event.key === 'Escape') event.preventDefault();
    if (event.key === 'Escape' || event.key === 'Tab') return close();
    const all = options();
    const now = all.indexOf(document.activeElement as HTMLButtonElement);
    const next = {
      ArrowDown: (now + 1) % all.length,
      ArrowUp: (now - 1 + all.length) % all.length,
      Home: 0,
      End: all.length - 1,
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    all[next]?.focus();
  };

  return (
    <div
      ref={root}
      className="action-menu"
      onClick={event => event.stopPropagation()}
      onKeyDown={onKeyDown}
    >
      <button
        ref={button}
        type="button"
        className="action-menu-button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={name}
        title={name}
        onClick={() => setOpen(value => !value)}
      >
        {icon}
      </button>
      {open &&
        createPortal(
          <div
            id={menuId}
            ref={menu}
            role="menu"
            aria-label={label}
            className="floating-menu action-menu-popup"
            style={place}
          >
            {heading && (
              <div role="presentation" className="action-menu-heading">
                {heading}
              </div>
            )}
            {items.map((item, index) => (
              <button
                key={index}
                type="button"
                role={item.checked === undefined ? 'menuitem' : 'menuitemcheckbox'}
                aria-checked={item.checked}
                tabIndex={-1}
                className={item.danger ? 'danger' : undefined}
                disabled={item.disabled}
                onClick={() => {
                  if (item.checked === undefined) close();
                  item.onSelect();
                }}
              >
                {item.label}
                {item.detail && <small>{item.detail}</small>}
              </button>
            ))}
          </div>,
          document.body
        )}
    </div>
  );
}
