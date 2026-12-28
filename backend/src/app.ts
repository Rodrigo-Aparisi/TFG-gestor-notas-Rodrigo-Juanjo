import attachmentRoutes from './routes/attachments';
import { ForbiddenError } from './errors/AppError';
import express from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import authRoutes from './routes/auth';
import appSessionRoutes from './routes/appSession';
import mediaRoutes from './routes/media';
import { mediaResponses } from './media/responses';
import notesRoutes from './routes/noteRoutes';
import importRoutes from './routes/importRoutes';
import groupRoutes from './routes/noteGroupRoutes';
import userGroupRoutes from './routes/userGroupsRoutes';
import accountRoutes from './routes/accountRoutes';
import pushRoutes from './routes/pushRoutes';
import proposalRoutes from './proposals/route';
import taskRoutes from './tasks/route';
import templateRoutes from './routes/templateRoutes';
import reminderRoutes from './routes/reminderRoutes';
import contactRoutes from './routes/contact';
import passwordRoutes from './routes/passwordRoutes';
import healthRoutes from './routes/healthRoutes';
import mcpRoutes from './mcp/route';
import obsidianRoutes from './obsidian/route';
import { createLimiters, ipLimiter } from './middleware/rateLimiter';
import { requireXRequestedWith, csrfOrigins } from './middleware/csrf';
import { errorHandler, notFoundHandler } from './middleware/errorHandler';
import { logger } from './config/logger';

/**
 * La aplicación Express sin escuchar ni conectar nada: index.ts la sirve tras validar el entorno
 * y esperar a la base, y los tests la montan con supertest (spec A 3.6, K-33).
 */
export function createApp(
  options: { limitEnv?: NodeJS.ProcessEnv; limitClock?: () => number } = {}
): express.Express {
  const app = express();
  const rateLimits = createLimiters(
    options.limitEnv || process.env,
    options.limitClock || Date.now
  );
  app.use((_req, res, next) => {
    res.locals.rateLimits = rateLimits;
    next();
  });

  // Un único salto de Caddy entregado por A; backend sin acceso público directo.
  // Caddy sustituye X-Forwarded-For del cliente; Express toma el salto derecho, nunca Forwarded.
  if (process.env.NODE_ENV === 'production') {
    app.set('trust proxy', 1);
  }

  // Security headers with Helmet
  const isProduction = process.env.NODE_ENV === 'production';

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          // 'unsafe-inline' sólo en desarrollo (Tailwind/CRA lo necesita en dev)
          styleSrc: isProduction ? ["'self'"] : ["'self'", "'unsafe-inline'"],
          scriptSrc: ["'self'"],
          // Eliminar data: (exfiltración); mantener blob: (imágenes locales)
          imgSrc: ["'self'", 'blob:'],
          connectSrc: ["'self'"],
          fontSrc: ["'self'"],
          objectSrc: ["'none'"],
          mediaSrc: ["'self'"],
          frameSrc: ["'none'"],
        },
      },
      // HSTS: 1 año, subdominios, preload — sólo en producción
      hsts: isProduction ? { maxAge: 31536000, includeSubDomains: true, preload: true } : false,
      crossOriginEmbedderPolicy: false,
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    })
  );

  app.use(
    /^\/(?:api\/)?(?:uploads|note-images|profile-images|group-note-images)(?:\/|$)/i,
    (_req, res) => {
      res.set('Cache-Control', 'private, no-store').status(404).end();
    }
  );

  // Antes de CORS: la llama la parte nativa de la app de iPhone y ninguna página debe poder leerla.
  app.use('/api/auth/app', appSessionRoutes);

  // CORS: always active; allowed origins controlled via ALLOWED_ORIGINS env var
  const allowedOrigins = csrfOrigins();

  app.use(
    cors({
      origin: (
        origin: string | undefined,
        callback: (err: Error | null, allow?: boolean) => void
      ) => {
        // Allow requests without Origin header (mobile apps, curl, server-to-server)
        if (!origin) {
          return callback(null, true);
        }
        if (allowedOrigins.includes(origin)) {
          return callback(null, true);
        }
        logger.warn('[CORS] Request rejected from unlisted origin');
        callback(new ForbiddenError('Origen no permitido', 'ORIGIN_DENIED'));
      },
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With'],
    })
  );

  // Antes del lector de los demás: una nota entera no cabe en sus 100 KiB, y aquí la llave se
  // comprueba antes de leer nada. Tampoco valen las cookies, así que no hay defensa CSRF.
  app.use('/api/obsidian', ipLimiter, obsidianRoutes);

  // También antes: comprueba la sesión y luego lee lotes de notas.
  app.use('/api/imports', ipLimiter, requireXRequestedWith, importRoutes);

  // Mover mil recordatorios de una vez no cabe en los 100 KiB de los demás.
  app.use('/api/reminders/batch', express.json({ limit: '256kb' }));
  // Una propuesta puede traer una nota entera.
  app.use(['/api/mcp', '/api/proposals'], express.json({ limit: '400kb' }));
  app.use(express.json());
  app.use(cookieParser());

  app.use('/api/health', healthRoutes); // sin rate limit — usada por healthchecks

  app.use('/api', ipLimiter);

  // Antes de la defensa CSRF: aquí no valen las cookies, solo una llave de lectura.
  app.use('/api/mcp', mcpRoutes);

  // Defensa CSRF: exige X-Requested-With en métodos mutantes de la API
  app.use('/api', requireXRequestedWith);
  app.use('/api/media', mediaRoutes);

  app.use('/api', attachmentRoutes);
  app.use('/api', mediaResponses);

  // Configurar rutas
  app.use('/api/auth', authRoutes); // Rutas de autenticación
  app.use('/api/notes', notesRoutes); // Rutas de notas
  app.use('/api/groups', groupRoutes);
  app.use('/api/user-groups', userGroupRoutes);
  app.use('/api/account', accountRoutes);
  app.use('/api/reminders', reminderRoutes);
  app.use('/api/push', pushRoutes);
  app.use('/api/templates', templateRoutes);
  app.use('/api/proposals', proposalRoutes);
  app.use('/api/tasks', taskRoutes);
  app.use('/api/contact', contactRoutes);
  app.use('/api/password', passwordRoutes);

  // Middleware de logging para depuración (solo en desarrollo)
  if (process.env.NODE_ENV !== 'production') {
    app.use((req, res, next) => {
      logger.debug('Petición recibida', { method: req.method });
      next();
    });
  }

  // Middleware para manejar rutas no encontradas (404)
  app.use(notFoundHandler);

  // Centralized error handler (MUST be last middleware)
  app.use(errorHandler);

  return app;
}
