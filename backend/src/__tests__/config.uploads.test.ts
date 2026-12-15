import fs from 'fs';
import os from 'os';
import path from 'path';
import { ensureUploadDirs, getUploadsDir } from '../config/uploads';

describe('uploads root (K-10)', () => {
  const saved = process.env.UPLOADS_DIR;
  afterEach(() => {
    if (saved === undefined) {
      delete process.env.UPLOADS_DIR;
    } else {
      process.env.UPLOADS_DIR = saved;
    }
  });

  it('is UPLOADS_DIR when it is set', () => {
    process.env.UPLOADS_DIR = '/app/uploads';
    expect(getUploadsDir()).toBe('/app/uploads');
  });

  it('is uploads under the working directory without UPLOADS_DIR', () => {
    delete process.env.UPLOADS_DIR;
    expect(getUploadsDir()).toBe(path.join(process.cwd(), 'uploads'));
  });

  it('ensureUploadDirs creates the three directories', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'uploads-'));
    ensureUploadDirs(root);
    expect(fs.readdirSync(root).sort()).toEqual([
      'group-note-images',
      'note-images',
      'profile-images',
    ]);
  });
});
