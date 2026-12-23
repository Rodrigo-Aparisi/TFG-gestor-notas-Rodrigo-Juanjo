import { Locator, Page } from '@playwright/test';

// La barra que se ve: la lateral en el ordenador, la de abajo en el móvil
export const navBar = (page: Page): Locator => page.getByRole('navigation', { name: /^Principal/ });

export const navLink = (page: Page, name: string): Locator =>
  navBar(page).getByRole('link', { name, exact: true });

export const weekButton = (page: Page): Locator =>
  navBar(page).getByRole('button', { name: 'Semana', exact: true });

export async function logoutUI(page: Page) {
  await page.goto('/settings');
  await page.getByRole('button', { name: 'Cerrar sesión', exact: true }).click();
}
