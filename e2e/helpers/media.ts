import { readFileSync } from 'node:fs';
import path from 'node:path';
import { Page, expect } from '@playwright/test';
import { TestUser } from './users';
export interface MediaFixture {
  expiredAttachment?: string;
  owner: TestUser;
  reader: TestUser;
  stranger: TestUser;
  note: string;
  group: string;
  groupNote: string;
  url: string;
  profile: string;
  groupUrl: string;
  size: number;
}
export function mediaFixture(key: string): MediaFixture {
  const all = JSON.parse(
    readFileSync(path.join(__dirname, '../.media-fixtures.json'), 'utf8')
  ) as Record<string, MediaFixture>;
  if (!all[key]) throw new Error('fixture_sintetico_ausente');
  return all[key];
}
export async function openPrint(page: Page, note: string): Promise<void> {
  const card = page.locator(`.note-card[data-note-id="${note}"]`);
  await card.locator('.focus-indicator').click();
  await expect(card).toHaveClass(/focused/);
  const button = card.getByTitle('Exportar', { exact: true });
  await page.mouse.move(0, 0);
  await button.focus();
  await button.press('Enter');
  const pdf = page.getByRole('menuitem', { name: /PDF$/ });
  await expect(pdf).toBeVisible();
  await pdf.focus();
  await pdf.press('Enter');
}
