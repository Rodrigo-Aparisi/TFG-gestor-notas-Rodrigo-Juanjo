import sharp from 'sharp';
import { inspectImage, decoderEnvironment } from '../attachments/imageInspection';
import { spawnSync } from 'child_process';
import { gif, synthetic } from './helpers/syntheticImages';
it.each(['jpeg', 'png', 'webp', 'gif'] as const)('recodifica %s sin metadatos', async format => {
  const result = await inspectImage(await synthetic(format));
  expect(result.category).toBe(format);
  expect(result.outputBytes).toBeGreaterThan(0);
  expect(result.outputMetadata).toBe(false);
  expect(result.outputFormat).toBe(format === 'gif' ? 'png' : format);
  if (format === 'png' || format === 'webp' || format === 'gif') {
    expect(result.transparent).toBe(true);
  }
});
it('el hijo no recibe secretos del entorno del padre', () => {
  const previous = process.env.B10_SMTP_SECRET;
  process.env.B10_SMTP_SECRET = 'SEÑUELO_NO_HEREDAR';
  try {
    const child = spawnSync(
      process.execPath,
      [
        '-e',
        "process.stdout.write(JSON.stringify({present:Object.hasOwn(process.env,'B10_SMTP_SECRET'),keys:Object.keys(process.env).sort(),path:process.env.PATH}))",
      ],
      { env: decoderEnvironment(), encoding: 'utf8' }
    );
    expect(child.status).toBe(0);
    expect(JSON.parse(child.stdout)).toEqual({
      present: false,
      keys: ['MALLOC_ARENA_MAX', 'PATH', 'VIPS_CONCURRENCY'],
      path: '/usr/local/bin:/usr/bin:/bin',
    });
    expect(child.stderr).toBe('');
  } finally {
    if (previous === undefined) {
      delete process.env.B10_SMTP_SECRET;
    } else {
      process.env.B10_SMTP_SECRET = previous;
    }
  }
});
it('aplica orientación 6 antes de medir la salida', async () => {
  const result = await inspectImage(await synthetic('jpeg'));
  expect(result).toMatchObject({ width: 2, height: 3, metadata: true, outputMetadata: false });
});
it.each([
  Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'),
  Buffer.from([255, 216, 255, 0]),
])('rechaza contenido ajeno o truncado', async input => {
  expect(['no_admitido', 'corrupto']).toContain((await inspectImage(input)).category);
});
it('rechaza GIF animado y cabeceras de animación PNG y WebP', async () => {
  expect((await inspectImage(gif(2))).category).toBe('animacion');
  const png = await synthetic('png');
  const actl = Buffer.alloc(20);
  actl.writeUInt32BE(8);
  actl.write('acTL', 4);
  expect(
    (await inspectImage(Buffer.concat([png.subarray(0, 33), actl, png.subarray(33)]))).category
  ).toBe('animacion');
  const webp = Buffer.concat([
    Buffer.from('RIFF'),
    Buffer.alloc(4),
    Buffer.from('WEBPANIM'),
    Buffer.alloc(10),
  ]);
  webp.writeUInt32LE(webp.length - 8, 4);
  expect((await inspectImage(webp)).category).toBe('animacion');
});
it('limita entrada, píxeles, dimensiones y tiempo sin propagar errores', async () => {
  expect((await inspectImage(Buffer.alloc(25 * 1024 * 1024 + 1))).category).toBe('limite_recursos');
  const wide = await sharp({ create: { width: 8193, height: 1, channels: 3, background: 'white' } })
    .png()
    .toBuffer();
  expect((await inspectImage(wide)).overDimension).toBe(true);
  const large = await sharp({
    create: { width: 5000, height: 5000, channels: 3, background: 'white' },
  })
    .png()
    .toBuffer();
  expect((await inspectImage(large)).overPixels).toBe(true);
  expect((await inspectImage(await synthetic('png'), 1)).category).toBe('limite_recursos');
});
