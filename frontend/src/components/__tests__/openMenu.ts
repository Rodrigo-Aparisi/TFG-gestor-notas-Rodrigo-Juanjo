import { screen, fireEvent } from '@testing-library/react';

/** Abre un menú de acciones; con "action", además elige esa opción. */
export function openMenu(menu: string, action?: string) {
  fireEvent.click(screen.getByRole('button', { name: menu }));
  if (action) fireEvent.click(screen.getByRole('menuitem', { name: action }));
}
export const openGroupMenu = (action?: string) => openMenu('Más acciones del grupo', action);
