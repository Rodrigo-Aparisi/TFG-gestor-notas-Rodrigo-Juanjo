import sharp from 'sharp';
import { recodeImage, inspectImage, watchDecoderMemory } from '../attachments/imageInspection';
import { spawn } from 'child_process';
import { once } from 'events';
import { synthetic, gif } from './helpers/syntheticImages';
it.each(['jpeg', 'png', 'webp', 'gif'] as const)('recodifica %s sin metadatos', async format => {
  const input = await synthetic(format),
    { inspection: r, data } = await recodeImage(input);
  const m = await sharp(data).metadata();
  expect(m.format).toBe(format === 'gif' ? 'png' : format);
  expect(m.exif).toBeUndefined();
  expect(m.icc).toBeUndefined();
  expect(m.xmp).toBeUndefined();
  expect(m.iptc).toBeUndefined();
  expect(m.orientation).toBeUndefined();
  expect(data.includes(Buffer.from('B10_METADATA_MARKER'))).toBe(false);
  expect(r.outputBytes).toBe(data.length);
  expect(data.equals(input)).toBe(false);
  if (format !== 'gif') {
    expect(m.width).toBe(2);
    expect(m.height).toBe(3);
  }
  if (format === 'png' || format === 'webp') {
    expect(r.transparent).toBe(true);
  }
});
it.each([
  ['svg', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>')],
  ['html', Buffer.from('<html>imagen</html>')],
  ['firma', Buffer.from('89504e470d0a1a0a00000000', 'hex')],
  ['gif animado', gif(2)],
  ['entrada grande', Buffer.alloc(10485761)],
] as const)('rechaza %s', async (_name, b) => {
  await expect(recodeImage(b)).rejects.toMatchObject({
    code: expect.stringMatching(/^ATTACHMENT_(FORMAT|LIMIT)$/),
  });
});
it.each(['png', 'webp'] as const)('rechaza animación %s', async format => {
  let b: Buffer;
  if (format === 'png') {
    const png = await synthetic('png'),
      chunk = Buffer.alloc(20);
    chunk.writeUInt32BE(8);
    chunk.write('acTL', 4);
    b = Buffer.concat([png.subarray(0, 33), chunk, png.subarray(33)]);
  } else {
    b = await sharp(Buffer.from([255, 0, 0, 0, 0, 255]), {
      raw: { width: 1, height: 2, channels: 3, pageHeight: 1 },
    })
      .webp({ lossless: true, delay: [100, 100] })
      .toBuffer();
    expect((await sharp(b, { animated: true }).metadata()).pages).toBe(2);
  }
  await expect(recodeImage(b)).rejects.toMatchObject({ code: 'ATTACHMENT_FORMAT' });
});
it('rechaza truncados después de una firma válida', async () => {
  const b = await synthetic('jpeg');
  await expect(recodeImage(b.subarray(0, Math.floor(b.length / 2)))).rejects.toMatchObject({
    code: 'ATTACHMENT_FORMAT',
  });
});
it('rechaza más de 8192 por dimensión', async () => {
  const b = await sharp({ create: { width: 8193, height: 1, channels: 3, background: 'red' } })
    .png()
    .toBuffer();
  await expect(recodeImage(b)).rejects.toMatchObject({ code: 'ATTACHMENT_LIMIT' });
});
it('rechaza más de 24 MP', async () => {
  const b = await sharp({ create: { width: 6000, height: 4001, channels: 3, background: 'red' } })
    .png()
    .toBuffer();
  await expect(recodeImage(b)).rejects.toMatchObject({ code: 'ATTACHMENT_LIMIT' });
});
it('el plazo incluye la cola y mata el proceso antes de devolver', async () => {
  await expect(recodeImage(await synthetic('png'), 1)).rejects.toMatchObject({
    code: 'ATTACHMENT_TEMPORARY',
  });
  expect((await recodeImage(await synthetic('png'))).data.length).toBeGreaterThan(0);
  await expect(recodeImage(await synthetic('png'), 5000, 1)).rejects.toMatchObject({
    code: 'ATTACHMENT_LIMIT',
  });
});
it('la cola llena devuelve un error controlado', async () => {
  const b = await synthetic('png');
  const r = await Promise.allSettled(Array.from({ length: 12 }, () => recodeImage(b)));
  expect(r.some(x => x.status === 'rejected' && x.reason.code === 'ATTACHMENT_TEMPORARY')).toBe(
    true
  );
});
it('la vigilancia RSS termina cuando el hijo sale inmediatamente', async () => {
  const child = spawn(process.execPath, ['-e', 'process.exit(0)'], { stdio: 'ignore' });
  const exceeded = jest.fn(),
    read = jest.fn(() => 'VmRSS: 0 kB');
  const clear = jest.spyOn(global, 'clearInterval');
  const monitor = watchDecoderMemory(child, exceeded, read);
  try {
    const [code] = await once(child, 'exit');
    expect(code).toBe(0);
    expect(clear).toHaveBeenCalledTimes(1);
    const calls = read.mock.calls.length;
    read.mockImplementation(() => {
      throw Object.assign(new Error('ausente'), { code: 'ENOENT' });
    });
    monitor.poll();
    expect(read).toHaveBeenCalledTimes(calls);
    expect(exceeded).not.toHaveBeenCalled();
  } finally {
    monitor.stop();
    clear.mockRestore();
    if (child.exitCode === null) {
      child.kill('SIGKILL');
    }
  }
});
it('admite exactamente 8192 píxeles por dimensión', async () => {
  const input = await sharp({ create: { width: 8192, height: 1, channels: 3, background: 'red' } })
    .png()
    .toBuffer();
  const { inspection: r } = await recodeImage(input);
  expect(r.width).toBe(8192);
  expect(r.overDimension).toBe(false);
});
it('la inspección B10 conserva su contrato sin devolver bytes', async () => {
  const r = await inspectImage(await synthetic('png'));
  expect(r.category).toBe('png');
  expect(r.outputMetadata).toBe(false);
  expect(r).not.toHaveProperty('data');
});
