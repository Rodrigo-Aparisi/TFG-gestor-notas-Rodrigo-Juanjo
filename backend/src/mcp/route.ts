import { createMcpHandler } from '@modelcontextprotocol/server';
import { Request as Asked, RequestHandler, Response as Reply, Router } from 'express';
import { mcpLimiter } from '../middleware/rateLimiter';
import { holderOf, KeyHolder, noteUse } from '../readKeys/service';
import logger from '../config/logger';
import { createReadServer } from './server';

const silent = () => undefined;
const quiet = { debug: silent, info: silent, warn: silent, error: silent, log: silent };

const mcp = createMcpHandler(
  ({ authInfo }) =>
    createReadServer(authInfo?.extra?.holder as KeyHolder, authInfo?.extra?.gone as AbortSignal),
  {
    responseMode: 'json',
    maxSubscriptions: 0,
    logger: quiet,
    // El error puede llevar lo que se preguntó: al registro no va.
    onerror: () => logger.warn('[MCP] Petición rechazada'),
  }
);

const refuse = (res: Reply, status: number, code: string, message: string) =>
  res.status(status).json({ code, error: { message, code } });

/** Solo vale una llave de lectura en `Authorization`. Las cookies y las sesiones no cuentan. */
const needKey: RequestHandler = async (req, res, next) => {
  res.set('Cache-Control', 'private, no-store');
  const token = /^Bearer +(\S+) *$/i.exec(req.headers.authorization ?? '')?.[1];
  try {
    const holder = token && (await holderOf(token, 'asistente'));
    if (!holder) {
      res.set('WWW-Authenticate', 'Bearer');
      refuse(res, 401, 'READ_KEY_INVALID', 'Esta llave no vale o ha caducado');
      return;
    }
    res.locals.readKey = holder;
    next();
  } catch {
    logger.error('[MCP] No se pudo comprobar la llave');
    refuse(res, 503, 'UNAVAILABLE', 'No disponible. Prueba dentro de un momento');
  }
};

const PRIVATE = new Set(['authorization', 'cookie', 'host', 'content-length', 'connection']);

function asWebRequest(req: Asked, signal: AbortSignal): Request {
  const headers = new Headers();
  for (const [name, value] of Object.entries(req.headers)) {
    if (value !== undefined && !PRIVATE.has(name)) {
      headers.set(name, Array.isArray(value) ? value.join(', ') : value);
    }
  }
  return new Request('http://localhost/api/mcp', {
    method: 'POST',
    headers,
    body: JSON.stringify(req.body),
    signal,
  });
}

const answer: RequestHandler = async (req, res) => {
  if (Array.isArray(req.body)) {
    refuse(res, 400, 'BATCH_NOT_ALLOWED', 'Manda los mensajes de uno en uno');
    return;
  }
  const holder = res.locals.readKey as KeyHolder;
  const gone = new AbortController();
  res.once('close', () => gone.abort());
  try {
    await noteUse(holder.keyId);
    const reply = await mcp.fetch(asWebRequest(req, gone.signal), {
      authInfo: {
        token: '',
        clientId: holder.keyId,
        scopes: [],
        extra: { holder, gone: gone.signal },
      },
      parsedBody: req.body,
    });
    const body = Buffer.from(await reply.arrayBuffer());
    if (res.destroyed) {
      return;
    }
    const type = reply.headers.get('content-type');
    if (type) {
      res.set('Content-Type', type);
    }
    res.status(reply.status).end(body);
  } catch {
    logger.error('[MCP] Petición fallida');
    if (!res.headersSent && !res.destroyed) {
      refuse(res, 500, 'INTERNAL_ERROR', 'No se ha podido responder');
    }
  }
};

const router = Router();
router.post('/', needKey, mcpLimiter, answer);
router.all('/', (_req, res) => {
  res.set('Allow', 'POST');
  refuse(res, 405, 'METHOD_NOT_ALLOWED', 'Aquí solo se usa POST');
});
export default router;
