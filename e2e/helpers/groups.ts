import { Page } from '@playwright/test';

/** Abre el menú de acciones del grupo; con "action", además elige esa opción. */
export async function openGroupMenu(page: Page, action?: string) {
  await page.getByRole('button', { name: 'Más acciones del grupo', exact: true }).click();
  if (action) await page.getByRole('menuitem', { name: action, exact: true }).click();
}
