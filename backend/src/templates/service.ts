import { Pool } from 'pg';
import { pool } from '../database';
import { ConflictError, NotFoundError } from '../errors/AppError';
import { sessionClock } from '../services/sessionCredentials';
import { withTransaction } from '../utils/db';
import { SaveTemplate } from '../validation/schemas/template.schema';

export interface Template extends Omit<SaveTemplate, 'version'> {
  id: string;
  version: number;
}

const MAX = 100;
/** También la usa la copia en ZIP. */
export const TEMPLATES_OF_USER = `SELECT id,name,title,content,folder_id AS "folderId",
    CASE WHEN reminder_days IS NOT NULL
      THEN json_build_object('days',reminder_days,'time',reminder_time) END AS reminder,
    CASE WHEN repeat IS NOT NULL
      THEN json_build_object('every',repeat,'day',repeat_day,'time',repeat_time) END AS repeat,
    is_diary AS "isDiary",version
  FROM note_templates WHERE user_id=$1`;
const changed = () =>
  new ConflictError('Esta plantilla ha cambiado en otro sitio', 'TEMPLATE_CHANGED');

export function createTemplates(db: Pool, clock: () => Date = () => sessionClock.now()) {
  return {
    async list(user: string): Promise<Template[]> {
      return (
        await db.query<Template>(
          `${TEMPLATES_OF_USER} ORDER BY is_diary DESC,position,created_at`,
          [user]
        )
      ).rows;
    },

    /** La crea o la cambia. Quien parte de una versión vieja recibe un 409 y no pisa nada. */
    save: (user: string, id: string, template: SaveTemplate): Promise<Template> =>
      withTransaction(async c => {
        // Una a una por cuenta: así ni se pasa del tope ni nacen dos plantillas del día.
        await c.query('SELECT 1 FROM users WHERE id=$1 FOR NO KEY UPDATE', [user]);
        const { version, name, title, content, folderId, reminder, repeat, isDiary } = template;
        if (folderId !== null) {
          const folder = await c.query<{ kind: string | null }>(
            'SELECT kind FROM note_groups WHERE id=$1 AND user_id=$2 FOR KEY SHARE',
            [folderId, user]
          );
          if (!folder.rows[0]) {
            throw new NotFoundError('Carpeta no encontrada', 'FOLDER_NOT_FOUND');
          }
          if (folder.rows[0].kind === 'diary') {
            throw new ConflictError('En Diario solo van las notas de cada día', 'DIARY_FOLDER');
          }
        }
        const values = [
          id,
          user,
          name,
          title,
          content,
          folderId,
          reminder?.days ?? null,
          reminder?.time ?? null,
          repeat?.every ?? null,
          repeat?.day ?? null,
          repeat?.time ?? null,
          clock(),
        ];
        if (version === undefined) {
          const mine = await c.query<{ total: number; diary: boolean }>(
            `SELECT count(*)::int AS total,COALESCE(bool_or(is_diary),false) AS diary
             FROM note_templates WHERE user_id=$1`,
            [user]
          );
          if (isDiary && mine.rows[0].diary) {
            throw changed();
          }
          if (mine.rows[0].total >= MAX) {
            throw new ConflictError(`Puedes tener ${MAX} plantillas`, 'TOO_MANY_TEMPLATES');
          }
          const made = await c.query(
            `INSERT INTO note_templates(id,user_id,name,title,content,folder_id,reminder_days,
               reminder_time,repeat,repeat_day,repeat_time,repeat_since,created_at,updated_at,
               is_diary,position)
             VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,
               CASE WHEN $9::text IS NOT NULL THEN $12::timestamptz END,$12,$12,$13,
               (SELECT COALESCE(MAX(position),-1)+1 FROM note_templates WHERE user_id=$2))
             ON CONFLICT(id) DO NOTHING`,
            [...values, isDiary]
          );
          if (!made.rowCount) {
            throw changed();
          }
        } else {
          const saved = await c.query(
            `UPDATE note_templates SET name=$3,title=$4,content=$5,folder_id=$6,reminder_days=$7,
               reminder_time=$8,
               repeat_since=CASE WHEN $9::text IS NULL THEN NULL
                 WHEN (repeat,repeat_day,repeat_time) IS NOT DISTINCT FROM ($9::text,$10::smallint,$11::text)
                 THEN repeat_since ELSE $12::timestamptz END,
               repeat=$9,repeat_day=$10,repeat_time=$11,updated_at=$12,version=version+1
             WHERE id=$1 AND user_id=$2 AND version=$13 AND is_diary=$14`,
            [...values, version, isDiary]
          );
          if (!saved.rowCount) {
            const there = await c.query('SELECT 1 FROM note_templates WHERE id=$1 AND user_id=$2', [
              id,
              user,
            ]);
            throw there.rowCount
              ? changed()
              : new NotFoundError('Esta plantilla ya no está', 'TEMPLATE_GONE');
          }
        }
        return (await c.query<Template>(`${TEMPLATES_OF_USER} AND id=$2`, [user, id])).rows[0];
      }, db),

    /** Las notas que salieron de ella se quedan. Quitar la que ya no está también vale. */
    async remove(user: string, id: string): Promise<void> {
      const found = await db.query<{ diary: boolean }>(
        'SELECT is_diary AS diary FROM note_templates WHERE id=$1 AND user_id=$2',
        [id, user]
      );
      if (found.rows[0]?.diary) {
        throw new ConflictError('La nota del día siempre tiene una plantilla', 'DIARY_TEMPLATE');
      }
      await db.query('DELETE FROM note_templates WHERE id=$1 AND user_id=$2 AND NOT is_diary', [
        id,
        user,
      ]);
    },
  };
}
export const templates = createTemplates(pool);
