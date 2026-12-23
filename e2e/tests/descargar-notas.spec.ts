import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { expectInsideOf, lowContrastTexts, offStyle } from '../helpers/layout';
import { png } from '../helpers/images';
import { apiToken, auth, createUser, loginUI } from '../helpers/users';

for (const [name, viewport] of Object.entries({
  ancho: { width: 1280, height: 800 },
  móvil: { width: 390, height: 844 },
})) {
  test(`descargar todas las notas en ${name}`, async ({ page, request }) => {
    await page.setViewportSize(viewport);
    const user = await createUser(request);
    const headers = auth(await apiToken(request, user));
    const created = await request.post('/api/notes', {
      headers,
      data: { title: 'Viaje a Roma', content: 'Llevar libro' },
    });
    const { id } = (await created.json()).note;
    const uploaded = await request.post('/api/notes/upload-image', {
      headers,
      multipart: { image: png('azul') },
    });
    expect(uploaded.status()).toBe(201);
    const added = await request.post(`/api/notes/${id}/attachments`, {
      headers,
      data: { attachmentId: (await uploaded.json()).attachment.id },
    });
    expect(added.status()).toBe(200);

    await loginUI(page, user);
    await page.goto('/settings');
    const section = page.locator('#cuenta-notas');
    const button = section.getByRole('button', { name: 'Descargar todas mis notas' });
    await button.scrollIntoViewIfNeeded();
    const arriving = page.waitForEvent('download');
    await button.click();
    const download = await arriving;
    expect(download.suggestedFilename()).toMatch(/^Olympus \d{4}-\d\d-\d\d\.zip$/);
    await expect(section.getByRole('status')).toHaveText(
      'La descarga ha empezado: 1 nota y 1 imagen (menos de 1 MB).'
    );
    await expect(page).toHaveURL(/\/settings$/);
    await section.screenshot({ path: `test-results/descargar-notas-${name}.png` });

    // El índice de un ZIP va al final y sin comprimir: si está entero, el archivo no llegó cortado
    const zip = await readFile(await download.path());
    expect(zip.subarray(-22, -18)).toEqual(Buffer.from('PK\x05\x06'));
    const index = zip.subarray(zip.readUInt32LE(zip.length - 6));
    for (const path of ['Notas/Viaje a Roma.md', `Imágenes/${id}-1.png`, 'LÉEME.md']) {
      expect(index.includes(path), path).toBe(true);
    }

    await expectInsideOf(page, '#cuenta-notas button', '#cuenta-notas');
    expect(await lowContrastTexts(page, '#cuenta-notas')).toEqual([]);
    expect(await offStyle(page)).toEqual([]);
  });
}
