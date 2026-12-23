import { expect, Locator, Page } from '@playwright/test';

/** Tarjeta de una nota en el tablero */
export const cardOf = (page: Page, id: string): Locator =>
  page.locator(`.note-card[data-note-id="${id}"]`);

/** Editor abierto: solo hay uno a la vez */
export const editorOf = (page: Page): Locator => page.locator('.note-editor');
export const contentOf = (page: Page): Locator =>
  editorOf(page).getByRole('textbox', { name: 'Contenido de la nota', exact: true });
/** Lo que se lee en el editor, línea a línea y sin las marcas de formato */
export const expectContent = (page: Page, text: string): Promise<void> =>
  expect(contentOf(page).locator('.cm-line')).toHaveText(text.split('\n'));
export const titleOf = (page: Page): Locator =>
  editorOf(page).getByRole('textbox', { name: 'Título de la nota', exact: true });

/** Botón que hay siempre en Notas: sirve para saber que la página está lista */
export const newNoteButton = (page: Page): Locator =>
  page.getByRole('button', { name: 'Nueva nota', exact: true });

export async function openNote(page: Page, id: string): Promise<Locator> {
  await cardOf(page, id).locator('.note-open').click();
  await expect(editorOf(page)).toBeVisible();
  return editorOf(page);
}

export async function closeNote(page: Page): Promise<void> {
  await editorOf(page).getByRole('button', { name: 'Cerrar nota', exact: true }).click();
  await expect(editorOf(page)).toHaveCount(0);
}

/** Abre el menú "···" de una tarjeta y elige una opción */
export async function cardMenu(card: Locator, action: string): Promise<void> {
  await card.locator('.action-menu-button').click();
  await card.page().getByRole('menuitem', { name: action, exact: true }).click();
}

/** Abre "Más acciones" del editor y elige una opción */
export async function editorMenu(page: Page, action: string): Promise<void> {
  await editorOf(page).getByRole('button', { name: 'Más acciones', exact: true }).click();
  await page.getByRole('menuitem', { name: action, exact: true }).click();
}

export const imageInput = (page: Page): Locator =>
  editorOf(page).locator('[data-note-image-input]');
