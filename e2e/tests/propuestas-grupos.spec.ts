import { APIRequestContext, Browser, expect, Page, test } from '@playwright/test';
import { groupWithMember } from '../helpers/groups';
import { expectInsideOf, lowContrastTexts, offStyle } from '../helpers/layout';
import { contentOf, editorMenu, editorOf, expectContent, titleOf } from '../helpers/notes';
import { loginUI } from '../helpers/users';

const NAME = 'Familia y amigos de la casa del pueblo';

const smallButtons = (page: Page, container: string) =>
  page
    .locator(`${container} button:visible`)
    .evaluateAll(all =>
      all.filter(b => b.getBoundingClientRect().height < 43.5).map(b => b.textContent)
    );

/** Un grupo con una nota de su propietaria, y cómo leerla tal y como está guardada. */
async function groupWithNote(request: APIRequestContext) {
  const fixture = await groupWithMember(request, NAME);
  const { group, ownerHeaders } = fixture;
  const path = `/api/user-groups/${group}/notes`;
  const created = await request.post(path, {
    data: { title: 'Cena del viernes', content: 'Tortilla\nEnsalada', attachmentIds: [] },
    headers: ownerHeaders,
  });
  expect(created.status()).toBe(201);
  const id = (await created.json()).note.id as string;
  const stored = async () => {
    const { notes } = await (await request.get(path, { headers: ownerHeaders })).json();
    const { title, content } = notes.find((note: { id: string }) => note.id === id);
    return { title, content };
  };
  return { ...fixture, id, stored, url: `/groups?group=${group}&note=${id}` };
}

const phoneContext = (browser: Browser) => {
  const { baseURL, ignoreHTTPSErrors, locale, timezoneId } = test.info().project.use;
  return browser.newContext({
    baseURL,
    ignoreHTTPSErrors,
    locale,
    timezoneId,
    viewport: { width: 360, height: 740 },
  });
};

/** Desde la banda del grupo hasta aceptarla. */
async function acceptFromGroup(page: Page, group: string, name: string, title: string) {
  await page.goto(`/groups?group=${group}`);
  const strip = page.getByRole('link', { name: /1 propuesta espera/ });
  await expect(strip).toContainText(title);
  await strip.click();
  const waiting = page.getByRole('list', { name: 'Esperan' });
  await expect(waiting).toContainText(`Cambio en una nota de ${NAME}`);
  await expect(waiting).toContainText(`${name} propone:`);
  await waiting.getByRole('link', { name: new RegExp(title) }).click();
  await expect(page.locator('.proposals-page')).toContainText(`, en ${NAME}`);
  await page.getByRole('button', { name: 'Aceptar', exact: true }).click();
  await expect(page.getByRole('list', { name: 'Hecho hace poco' })).toContainText(
    `De ${name}, lo aceptaste tú`
  );
}

test('un miembro que solo lee la nota del grupo propone y otra persona acepta', async ({
  page,
  browser,
  request,
}) => {
  const { owner, member, group, id, stored, url } = await groupWithNote(request);
  const phone = await phoneContext(browser);
  try {
    const theirs = await phone.newPage();
    await loginUI(theirs, member);
    await theirs.goto(url);
    await expect(contentOf(theirs)).toHaveAttribute('aria-readonly', 'true');
    await theirs.getByRole('button', { name: 'Proponer un cambio' }).click();
    const form = theirs.locator('.propose');
    await form.getByRole('textbox', { name: 'Texto' }).fill('Tortilla\nEnsalada\nHelado');
    await theirs.screenshot({ path: 'test-results/grupos-proponer-movil.png' });
    await expectInsideOf(theirs, '.propose button', '.propose');
    expect(await smallButtons(theirs, '.propose')).toEqual([]);
    expect(await lowContrastTexts(theirs, '.propose')).toEqual([]);
    expect(await offStyle(theirs)).toEqual([]);
    await form.getByRole('button', { name: `Enviar a ${owner.username}` }).click();
    await expect(theirs.locator('.propose-bar')).toContainText(
      `Tu propuesta espera a ${owner.username}`
    );
    expect((await stored()).content).toBe('Tortilla\nEnsalada');

    await loginUI(page, owner);
    await acceptFromGroup(page, group, member.username, 'Cena del viernes');
    expect((await stored()).content).toBe('Tortilla\nEnsalada\nHelado');

    // Quien la propuso ve cómo quedó, con el nombre largo del grupo, y vuelve a la nota
    await theirs.goto('/proposals');
    const mine = theirs.getByRole('list', { name: 'Las tuyas' });
    await expect(mine).toContainText(`Cambio en una nota de ${NAME}`);
    await expect(mine).toContainText(`Aceptada por ${owner.username}`);
    await theirs.screenshot({ path: 'test-results/grupos-tuyas-movil.png' });
    await expectInsideOf(theirs, '.proposal-card > *', '.proposals-page');
    await mine.getByRole('link', { name: 'Abrir la nota Cena del viernes' }).click();
    await expect(theirs).toHaveURL(new RegExp(id));
    await expectContent(theirs, 'Tortilla\nEnsalada\nHelado');
  } finally {
    await phone.close();
  }
});

test('un administrador propone desde el menú y otra persona acepta', async ({
  page,
  browser,
  request,
}) => {
  const { owner, member, ownerHeaders, group, stored, url } = await groupWithNote(request);
  const promoted = await request.put(`/api/user-groups/${group}/members/${member.id}/role`, {
    data: { role: 'admin' },
    headers: ownerHeaders,
  });
  expect(promoted.ok()).toBe(true);
  const phone = await phoneContext(browser);
  try {
    const theirs = await phone.newPage();
    await loginUI(theirs, member);
    await theirs.goto(url);
    // Lo que tenía a medio escribir se guarda como suyo, no como propuesta
    await titleOf(theirs).fill('Cena del sábado');
    await editorMenu(theirs, 'Proponer un cambio');
    const form = theirs.locator('.propose');
    await expect(form.getByRole('heading', { name: 'Proponer un cambio' })).toBeFocused();
    expect(await stored()).toEqual({ title: 'Cena del sábado', content: 'Tortilla\nEnsalada' });
    await form.getByRole('textbox', { name: 'Texto' }).fill('Tortilla\nEnsalada\nHelado');
    await form.getByRole('button', { name: `Enviar a ${owner.username}` }).click();
    await expect(theirs.locator('.propose-bar')).toContainText(
      `Tu propuesta espera a ${owner.username}`
    );
    await theirs.screenshot({ path: 'test-results/grupos-espera-movil.png' });
    expect(await smallButtons(theirs, '.propose-bar')).toEqual([]);
    expect((await stored()).content).toBe('Tortilla\nEnsalada');

    // La suya no la decide: no le espera a él
    await theirs.goto('/proposals');
    await expect(theirs.getByRole('list', { name: 'Las tuyas' })).toContainText(
      `Espera a ${owner.username}`
    );
    await expect(theirs.getByRole('list', { name: 'Esperan' })).toHaveCount(0);

    await loginUI(page, owner);
    await acceptFromGroup(page, group, member.username, 'Cena del sábado');
    expect((await stored()).content).toBe('Tortilla\nEnsalada\nHelado');

    // En el historial, cada cual lee quién la aceptó
    for (const [who, text] of [
      [page, 'la aceptaste tú'],
      [theirs, `la aceptó ${owner.username}`],
    ] as const) {
      await who.goto(url);
      await editorOf(who).getByRole('button', { name: 'Historial', exact: true }).click();
      await expect(who.getByRole('group', { name: 'Historial de la nota' })).toContainText(
        `Propuesta de ${member.username}, ${text}`
      );
    }
  } finally {
    await phone.close();
  }
});
