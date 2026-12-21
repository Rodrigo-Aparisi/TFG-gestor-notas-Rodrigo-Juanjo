import { randomUUID } from 'node:crypto';
import { APIRequestContext, Page, expect } from '@playwright/test';

// Cabecera que pide el middleware CSRF del backend en las peticiones que cambian algo
export const XRW = {
  'X-Requested-With': 'XMLHttpRequest',
  Origin: new URL(process.env.E2E_BASE_URL || 'https://localhost:18443').origin,
};

export interface TestUser {
  id: string;
  username: string;
  email: string;
  password: string;
}

// Datos de un usuario nuevo: cada test usa los suyos (spec A 3.4)
export function newUserData(): Omit<TestUser, 'id'> {
  const username = `e2e_${randomUUID().replace(/-/g, '').slice(0, 16)}`;
  return { username, email: `${username}@example.test`, password: 'Clave-e2e-1A' };
}

// Usuario único creado por la API de registro
export async function createUser(request: APIRequestContext): Promise<TestUser> {
  const data = newUserData();
  const response = await request.post('/api/auth/register', { data, headers: XRW });
  expect(response.status(), await response.text()).toBe(201);
  const body = await response.json();
  return { ...data, id: body.user.id };
}

// Token de acceso por la API de login
export async function apiToken(request: APIRequestContext, user: Omit<TestUser, 'id'>) {
  const response = await request.post('/api/auth/login', {
    data: { email: user.email, password: user.password },
    headers: XRW,
  });
  expect(response.status(), await response.text()).toBe(200);
  return (await response.json()).token as string;
}

export const auth = (token: string) => ({ ...XRW, Authorization: `Bearer ${token}` });

// Login por el formulario; deja la página en /notes
export async function loginUI(page: Page, user: Omit<TestUser, 'id'>) {
  await page.goto('/login');
  const form = page.locator('.form-box.login');
  await form.locator('input[name="email"]').fill(user.email);
  await form.locator('input[name="password"]').fill(user.password);
  await form.getByRole('button', { name: 'Iniciar Sesión' }).click();
  await expect(page).toHaveURL(/\/notes$/);
}
