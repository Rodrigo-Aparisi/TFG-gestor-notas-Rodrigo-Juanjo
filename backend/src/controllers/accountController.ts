import { getProfileImageUrl } from '../utils/urlHelpers';
import { BodyRequest } from '../middleware/validate';
import * as schema_user from '../validation/schemas/user.schema';
import * as schema_operations from '../validation/schemas/operations.schema';
import { Request, Response, NextFunction } from 'express';
import { pool } from '../database';
import { sessions } from '../services/sessions';
import { clearSessionCookies } from '../services/sessionCredentials';
import { QueryResult } from 'pg';
import dotenv from 'dotenv';
import { ConflictError, NotFoundError, UnauthorizedError } from '../errors/AppError';
import { deleteAccountSafely, OwnedGroupsError } from '../services/accountDeletion';

dotenv.config();

export const accountController = {
  updateUser: async (
    req: BodyRequest<typeof schema_user.updateUserSchema>,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      if (!req.user?.sessionId || !req.user.authVersion) {
        throw new UnauthorizedError('Sesión no válida', 'SESSION_REVOKED');
      }
      const result = await sessions.updateAccount(
        { id: req.user.id, sid: req.user.sessionId, ver: req.user.authVersion, purpose: 'access' },
        req.body
      );
      if (result.reloginRequired) {
        clearSessionCookies(res);
      }
      res.json({
        message: 'Usuario actualizado exitosamente',
        user: { ...result.user, profile_image: getProfileImageUrl(result.user.profile_image) },
        reloginRequired: result.reloginRequired,
      });
    } catch (error) {
      if ((error as { code?: string })?.code === '23505') {
        return next(new ConflictError('El usuario o correo ya existe', 'USER_EXISTS'));
      }
      next(error);
    }
  },

  getProfile: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = req.user!.id;

      const result: QueryResult = await pool.query(
        'SELECT id, username, email, profile_image, created_at FROM users WHERE id = $1',
        [userId]
      );

      if (result.rows.length === 0) {
        return next(new NotFoundError('Usuario no encontrado'));
      }

      // Construir respuesta con URL completa de la imagen si existe
      const userResponse = {
        ...result.rows[0],
        profile_image: getProfileImageUrl(result.rows[0].profile_image),
      };

      res.json({ user: userResponse });
    } catch (error) {
      next(error);
    }
  },

  deleteAccount: async (
    req: BodyRequest<typeof schema_operations.deleteAccountBody>,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      await deleteAccountSafely(req.user?.id ?? '', req.body.password);
      clearSessionCookies(res);
      res.json({ message: 'Cuenta eliminada correctamente' });
    } catch (e) {
      if (e instanceof OwnedGroupsError) {
        res.status(409).json({
          error: {
            code: 'OWNED_GROUPS_PENDING',
            message: 'Transfiere o elimina tus grupos antes de dar de baja la cuenta',
          },
          code: 'OWNED_GROUPS_PENDING',
          message: 'Transfiere o elimina tus grupos antes de dar de baja la cuenta',
          pendingGroups: e.groups,
        });
        return;
      }
      next(e);
    }
  },

  getUserSettings: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = req.user!.id;

      const result: QueryResult = await pool.query('SELECT * FROM settings WHERE user_id = $1', [
        userId,
      ]);

      if (result.rows.length === 0) {
        const defaultSettings = {
          theme: 'dark',
          notifications_enabled: true,
          language: 'es',
        };

        const newSettingsResult: QueryResult = await pool.query(
          `INSERT INTO settings (user_id, theme, notifications_enabled, language)
                     VALUES ($1, $2, $3, $4)
                     ON CONFLICT (user_id) DO UPDATE SET user_id = EXCLUDED.user_id
                     RETURNING *`,
          [
            userId,
            defaultSettings.theme,
            defaultSettings.notifications_enabled,
            defaultSettings.language,
          ]
        );

        res.json(newSettingsResult.rows[0]);
      } else {
        res.json(result.rows[0]);
      }
    } catch (error) {
      next(error);
    }
  },

  updateUserSettings: async (
    req: BodyRequest<typeof schema_operations.settingsBody>,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      const userId = req.user!.id;
      const { theme, notifications_enabled, language } = req.body;

      const result = await pool.query(
        `INSERT INTO settings (user_id, theme, notifications_enabled, language)
         VALUES ($1, COALESCE($2, 'dark'), COALESCE($3, true), COALESCE($4, 'es'))
         ON CONFLICT (user_id) DO UPDATE SET
           theme = COALESCE($2, settings.theme),
           notifications_enabled = COALESCE($3, settings.notifications_enabled),
           language = COALESCE($4, settings.language), updated_at = NOW()
         RETURNING *`,
        [userId, theme, notifications_enabled, language]
      );

      res.json(result.rows[0]);
    } catch (error) {
      next(error);
    }
  },
};
