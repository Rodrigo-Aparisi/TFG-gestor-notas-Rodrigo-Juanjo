import sharp from 'sharp';
export const gif = (frames = 1): Buffer =>
  Buffer.from(
    '47494638396101000100800000000000ffffff' +
      '21f90401000000002c0000000001000100000202440100'.repeat(frames) +
      '3b',
    'hex'
  );
export async function synthetic(format: 'jpeg' | 'png' | 'webp' | 'gif'): Promise<Buffer> {
  if (format === 'gif') {
    return gif();
  }
  const pixels = Buffer.from([
    255, 0, 0, 255, 0, 255, 0, 0, 0, 0, 255, 255, 255, 255, 0, 128, 0, 0, 0, 255, 255, 255, 255,
    255,
  ]);
  const encoded = await sharp(pixels, { raw: { width: 3, height: 2, channels: 4 } })
    .toFormat(format)
    .withMetadata({ orientation: 6 })
    .toBuffer();
  if (format !== 'jpeg') {
    return encoded;
  }
  const marker = Buffer.from('B10_METADATA_MARKER');
  const comment = Buffer.alloc(4);
  comment[0] = 255;
  comment[1] = 254;
  comment.writeUInt16BE(marker.length + 2, 2);
  return Buffer.concat([encoded.subarray(0, 2), comment, marker, encoded.subarray(2)]);
}
