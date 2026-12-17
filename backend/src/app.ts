import { ForbiddenError } from './errors/AppError';
import express from 'express';
import path from 'path';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import authRoutes from './routes/auth';
import mediaRoutes from './routes/media';
import notesRoutes from './routes/noteRoutes';
import groupRoutes from './routes/noteGroupRoutes';
import userGroupRoutes from './routes/userGroupsRoutes';
import accountRoutes from './routes/accountRoutes';
import reminderRoutes from './routes/reminderRoutes';
import contactRoutes from './routes/contact';
import passwordRoutes from './routes/passwordRoutes';
import healthRoutes from './routes/healthRoutes';
import { generalApiLimiter, uploadsLimiter } from './middleware/rateLimiter';
import { requireXRequestedWith } from './middleware/csrf';
import { errorHandler, notFoundHandler } from './middleware/errorHandler';
import { getUploadsDir } from './config/uploads';
import { logger } from './config/logger';

/**
 * La aplicación Express sin escuchar ni conectar nada: index.ts la sirve tras validar el entorno
 * y esperar a la base, y los tests la montan con supertest (spec A 3.6, K-33).
 */
export function createApp(): express.Express {
  const app = express();

  // Trust the first reverse proxy (Nginx/Cloudflare) to get real client IP for rate limiting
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

  // Ficheros subidos: una sola raíz, UPLOADS_DIR (spec A 3.1, K-10). `/uploads` cubre también
  // `/uploads/group-note-images`; `/note-images` es la ruta de las imágenes de notas.
  const uploadsDir = getUploadsDir();
  app.use('/note-images', uploadsLimiter);
  app.use('/uploads', uploadsLimiter);
  app.use('/note-images', express.static(path.join(uploadsDir, 'note-images')));
  app.use('/uploads', express.static(uploadsDir));

  // CORS: always active; allowed origins controlled via ALLOWED_ORIGINS env var
  const rawOrigins =
    process.env.ALLOWED_ORIGINS || process.env.FRONTEND_URL || 'http://localhost:3000';
  const allowedOrigins = rawOrigins
    .split(',')
    .map((o: string) => o.trim())
    .filter(Boolean);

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

  app.use(express.json());
  app.use(cookieParser());
  app.use('/api/media', mediaRoutes);

  app.use('/api/health', healthRoutes); // sin rate limit — usada por healthchecks

  // Apply rate limiting to all API routes
  app.use('/api', generalApiLimiter);

  // Defensa CSRF: exige X-Requested-With en métodos mutantes de la API
  app.use('/api', requireXRequestedWith);

  app.use(
    '/uploads',
    (
      err: Error & { code?: string },
      req: express.Request,
      res: express.Response,
      next: express.NextFunction
    ) => {
      if (err && err.code === 'EACCES') {
        logger.error('Error de permisos en el sistema de archivos');
        return res.status(500).json({
          success: false,
          error: { message: 'Error de permisos al acceder a los archivos' },
        });
      }
      if (err && err.code === 'ENOENT') {
        return res.status(404).json({
          success: false,
          error: { message: 'Imagen no encontrada' },
        });
      }
      next(err);
    }
  );

  // Configurar rutas
  app.use('/api/auth', authRoutes); // Rutas de autenticación
  app.use('/api/notes', notesRoutes); // Rutas de notas
  app.use('/api/groups', groupRoutes);
  app.use('/api/user-groups', userGroupRoutes);
  app.use('/api/account', accountRoutes);
  app.use('/api/reminders', reminderRoutes);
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
