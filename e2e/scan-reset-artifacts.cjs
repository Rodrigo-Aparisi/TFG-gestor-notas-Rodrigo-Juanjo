'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { inflateRawSync, deflateRawSync, gunzipSync, gzipSync } = require('node:zlib');
const sha = value => createHash('sha256').update(value).digest('hex');
const MAX = 64 * 1024 * 1024;
function checker(digests) {
  let bytes = 0;
  function scan(buffer, depth = 0) {
    bytes += buffer.length;
    if (depth > 8 || buffer.length > MAX || bytes > 4 * MAX) throw new Error('limite');
    if (buffer[0] === 0x1f && buffer[1] === 0x8b)
      return scan(gunzipSync(buffer, { maxOutputLength: MAX }), depth + 1);
    if (buffer.length >= 4 && buffer.readUInt32LE(0) === 0x04034b50) {
      let end = -1;
      for (let i = buffer.length - 22; i >= Math.max(0, buffer.length - 65557); i--)
        if (buffer.readUInt32LE(i) === 0x06054b50) {
          end = i;
          break;
        }
      if (end < 0) throw new Error('zip_invalido');
      const entries = buffer.readUInt16LE(end + 10);
      let offset = buffer.readUInt32LE(end + 16);
      for (let i = 0; i < entries; i++) {
        if (buffer.readUInt32LE(offset) !== 0x02014b50) throw new Error('zip_invalido');
        const flags = buffer.readUInt16LE(offset + 8),
          method = buffer.readUInt16LE(offset + 10);
        const size = buffer.readUInt32LE(offset + 20),
          plainSize = buffer.readUInt32LE(offset + 24);
        const name = buffer.readUInt16LE(offset + 28),
          extra = buffer.readUInt16LE(offset + 30),
          comment = buffer.readUInt16LE(offset + 32);
        const local = buffer.readUInt32LE(offset + 42);
        if (flags & 1 || plainSize > MAX || size > MAX || buffer.readUInt32LE(local) !== 0x04034b50)
          throw new Error('zip_invalido');
        const start =
          local + 30 + buffer.readUInt16LE(local + 26) + buffer.readUInt16LE(local + 28);
        if (start + size > buffer.length) throw new Error('zip_invalido');
        scan(buffer.subarray(offset + 46, offset + 46 + name), depth + 1);
        const packed = buffer.subarray(start, start + size);
        if (method === 0) scan(packed, depth + 1);
        else if (method === 8) scan(inflateRawSync(packed, { maxOutputLength: MAX }), depth + 1);
        else throw new Error('zip_no_admitido');
        offset += 46 + name + extra + comment;
      }
      return;
    }
    let text = buffer.toString('utf8');
    text = text.replace(/data:application\/zip;base64,([A-Za-z0-9+/=]+)/g, (_all, encoded) => {
      scan(Buffer.from(encoded, 'base64'), depth + 1);
      return '';
    });
    for (const match of text.matchAll(/[A-Za-z0-9_-]{43,}/g)) {
      const word = match[0];
      for (let i = 0; i <= word.length - 43; i++)
        if (digests.has(sha(word.slice(i, i + 43)))) throw new Error('secreto');
    }
  }
  return scan;
}
function files(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const file = path.join(dir, entry.name);
    if (entry.isSymbolicLink()) throw new Error('enlace_no_admitido');
    return entry.isDirectory() ? files(file) : [file];
  });
}
const roots = [path.join(__dirname, 'test-results'), path.join(__dirname, 'playwright-report')];
try {
  if (process.argv.includes('--self-test')) {
    const secret = 'a'.repeat(43),
      digests = new Set([sha(secret)]);
    checker(digests)(Buffer.from('resultado_sin_secretos'));
    const packed = deflateRawSync(Buffer.from(secret));
    const local = Buffer.alloc(30),
      central = Buffer.alloc(46),
      end = Buffer.alloc(22);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(packed.length, 18);
    local.writeUInt32LE(43, 22);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(8, 10);
    central.writeUInt32LE(packed.length, 20);
    central.writeUInt32LE(43, 24);
    end.writeUInt32LE(0x06054b50, 0);
    end.writeUInt16LE(1, 8);
    end.writeUInt16LE(1, 10);
    end.writeUInt32LE(46, 12);
    end.writeUInt32LE(local.length + packed.length, 16);
    const zip = Buffer.concat([local, packed, central, end]);
    const embedded = Buffer.from('data:application/zip;base64,' + zip.toString('base64'));
    for (const buffer of [
      Buffer.from('prefijo' + secret + 'sufijo'),
      gzipSync(secret),
      zip,
      embedded,
    ]) {
      let rejected = false;
      try {
        checker(digests)(buffer);
      } catch {
        rejected = true;
      }
      if (!rejected) throw new Error('detector_inoperante');
    }
    process.stdout.write('reset_scanner_autoprueba_ok\n');
  } else {
    const runnerLog = process.argv.includes('--runner-log');
    const runnerOutput = runnerLog ? fs.readFileSync(0) : undefined;
    const hashes = fs
      .readFileSync(path.join(__dirname, '.reset-digests'), 'utf8')
      .trim()
      .split('\n');
    if (hashes.length < (runnerLog ? 1 : 4) || hashes.some(h => !/^[0-9a-f]{64}$/.test(h)))
      throw new Error('registro_incompleto');
    const scan = checker(new Set(hashes)),
      input = runnerOutput ?? fs.readFileSync(0);
    scan(input);
    if (runnerLog) {
      process.stdout.write(input);
    } else {
      const artifacts = roots.flatMap(files);
      if (!artifacts.length) throw new Error('sin_artefactos');
      for (const file of artifacts) {
        scan(Buffer.from(path.basename(file)));
        scan(fs.readFileSync(file));
      }
      process.stdout.write('reset_privacidad_verificada\n');
    }
  }
} catch (error) {
  const reason =
    error instanceof Error &&
    [
      'registro_incompleto',
      'limite',
      'zip_invalido',
      'sin_artefactos',
      'detector_inoperante',
      'zip_no_admitido',
      'secreto',
      'enlace_no_admitido',
    ].includes(error.message)
      ? error.message
      : 'lectura';
  if (!process.argv.includes('--self-test'))
    for (const root of roots) fs.rmSync(root, { recursive: true, force: true });
  process.stderr.write('reset_privacidad_fallo ' + reason + '\n');
  process.exitCode = 1;
}
