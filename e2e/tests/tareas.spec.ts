import { expect, test } from '@playwright/test';
import { groupWithMember } from '../helpers/groups';
import { expectInsideOf, lowContrastTexts, offStyle } from '../helpers/layout';
import { closeNote, contentOf, openNote } from '../helpers/notes';
import { loginUI } from '../helpers/users';

for (const [name, viewport] of Object.entries({
  ancho: { width: 1280, height: 800 },
  móvil: { width: 390, height: 844 },
})) {
  test(`asignar una tarea y verla en Hoy en ${name}`, async ({ page, request, browser }) => {
    const f = await groupWithMember(request, 'Piso');
    const created = await request.post(`/api/user-groups/${f.group}/notes`, {
      headers: f.ownerHeaders,
      data: { title: 'Compra', content: '- [ ] Pan\n- [ ] Leche' },
    });
    expect(created.status()).toBe(201);
    const id = (await created.json()).note.id as string;
    const url = `/api/user-groups/${f.group}/notes`;
    const text = async () => {
      const { notes } = await (await request.get(url, { headers: f.ownerHeaders })).json();
      return notes.find((note: { id: string }) => note.id === id).content as string;
    };

    // Quien reparte: escribe @ al final de la primera casilla
    await page.setViewportSize(viewport);
    await loginUI(page, f.owner);
    await page.goto(`/groups?group=${f.group}`);
    await openNote(page, id);
    await contentOf(page).locator('.cm-line').first().click();
    await page.keyboard.press('End');
    await page.keyboard.type(' @');
    const who = page.getByRole('dialog', { name: '¿Quién lo hace?' });
    await expect(who.getByRole('button', { name: f.member.username })).toBeVisible();
    await expect(who.locator('li button').first()).toBeFocused();
    await page.screenshot({ path: `test-results/tareas-quien-${name}.png` });
    await who.getByRole('button', { name: f.member.username }).click();
    const when = page.getByRole('dialog', { name: '¿Para qué día?' });
    await expect(when.getByRole('button', { name: 'Sin fecha' })).toBeFocused();
    await page.screenshot({ path: `test-results/tareas-dia-${name}.png` });
    await when.getByRole('button', { name: 'Hoy' }).click();
    await expect(when).toHaveCount(0);
    await expect(contentOf(page)).toContainText(`@${f.member.username}`);
    await expect.poll(text).toMatch(new RegExp(`^- \\[ \\] Pan +\\[\\[@${f.member.id}\\|\\d`));
    await page.screenshot({ path: `test-results/tareas-nota-${name}.png` });
    await closeNote(page);

    // Quien la tiene: la ve en Hoy, la marca, y la casilla de la nota queda hecha
    const other = await browser.newContext({ ignoreHTTPSErrors: true, viewport });
    const day = await other.newPage();
    await loginUI(day, f.member);
    await day.goto('/day');
    const mine = day.getByRole('region', { name: 'Te toca' });
    await expect(mine.getByRole('link', { name: /Pan/ })).toContainText('Compra, grupo Piso');
    await expect(mine.getByRole('listitem')).toHaveCount(1);
    await day.screenshot({ path: `test-results/tareas-hoy-${name}.png` });
    await expectInsideOf(day, '.day-tasks li > *', '.day-tasks');
    expect(await lowContrastTexts(day, '.day-tasks')).toEqual([]);
    await day.mouse.move(0, 0);
    await expect.poll(() => offStyle(day)).toEqual([]);
    const checked = day.waitForResponse(r => r.url().endsWith('/api/tasks/check'));
    await mine.getByRole('checkbox').click();
    expect((await checked).status()).toBe(200);
    expect(await text()).toMatch(/^- \[x\] Pan .*\n- \[ \] Leche$/);
    await day.screenshot({ path: `test-results/tareas-hecha-${name}.png` });

    // Fuera del grupo deja de verla
    const removed = await request.delete(`/api/user-groups/${f.group}/members/${f.member.id}`, {
      headers: f.ownerHeaders,
    });
    expect(removed.status()).toBe(200);
    const left = await request.get('/api/tasks', { headers: f.memberHeaders });
    expect((await left.json()).tasks).toEqual([]);
    await other.close();
  });
}
