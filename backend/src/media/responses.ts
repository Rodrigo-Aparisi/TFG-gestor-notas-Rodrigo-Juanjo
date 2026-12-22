import { RequestHandler } from 'express';
import { pool } from '../database';
import { sessionClock } from '../services/sessionCredentials';
import { descriptor, MediaKind, visibleAttachments, uuid } from './registry';
import { mediaFailure } from './session';
async function project(value: unknown, actor: string | undefined): Promise<unknown> {
  if (Array.isArray(value)) {
    return Promise.all(value.map(v => project(v, actor)));
  }
  if (!value || typeof value !== 'object' || value instanceof Date) {
    return value;
  }
  const row = value as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(row)) {
    if (!['images', 'profile_image', 'attachments', 'profile_attachment'].includes(key)) {
      out[key] = await project(item, actor);
    }
  }
  if ('images' in row) {
    const kind: MediaKind = typeof row.group_id === 'string' ? 'group-notes' : 'notes';
    const id = typeof row.id === 'string' ? row.id : '';
    const rows =
      actor && uuid.test(id)
        ? await visibleAttachments(pool, actor, kind, id, sessionClock.now())
        : [];
    const attachments = rows.map(a => descriptor(kind, id, a));
    out.attachments = attachments;
    out.images = attachments.map(a => a.url);
  }
  if ('profile_image' in row) {
    const id = String('role' in row && 'user_id' in row ? row.user_id : row.id || '');
    const rows =
      actor && uuid.test(id)
        ? await visibleAttachments(pool, actor, 'profiles', id, sessionClock.now())
        : [];
    const attachment = rows[0] ? descriptor('profiles', id, rows[0]) : null;
    out.profile_attachment = attachment;
    out.profile_image = attachment?.url ?? null;
  }
  return out;
}
export const mediaResponses: RequestHandler = (req, res, next) => {
  const send = res.json.bind(res);
  res.json = (body: unknown) => {
    res.json = send;
    const conflict =
      res.statusCode === 409 &&
      body &&
      typeof body === 'object' &&
      (body as { error?: { code?: string } }).error?.code === 'NOTE_CONFLICT';
    if (res.statusCode >= 400 && !conflict) {
      return send(body);
    }
    let actor = req.user?.id;
    if (
      req.originalUrl === '/api/auth/login' &&
      res.statusCode === 200 &&
      body &&
      typeof body === 'object'
    ) {
      const login = body as { token?: unknown; user?: { id?: string } };
      if (typeof login.token === 'string') {
        actor = login.user?.id;
      }
    }
    void project(body, actor)
      .then(result => {
        if (!res.destroyed) {
          send(result);
        }
      })
      .catch(() => {
        if (!res.headersSent) {
          mediaFailure(res, 503, 'MEDIA_UNAVAILABLE');
        } else {
          res.destroy();
        }
      });
    return res;
  };
  next();
};
