-- Nota del día y plantillas. La carpeta Diario es una carpeta como las demás, con su marca: así el
-- ZIP, Obsidian y las llaves de lectura la tratan sin saber nada de ella.
ALTER TABLE note_groups ADD COLUMN IF NOT EXISTS kind text CHECK (kind = 'diary');
CREATE UNIQUE INDEX IF NOT EXISTS note_groups_diario ON note_groups(user_id) WHERE kind = 'diary';

ALTER TABLE notes ADD COLUMN IF NOT EXISTS diary_day date;
-- Una por día. Las de la papelera no cuentan: tirar la de hoy deja empezar otra.
CREATE UNIQUE INDEX IF NOT EXISTS notes_dia ON notes(user_id, diary_day)
  WHERE diary_day IS NOT NULL AND is_deleted IS NOT TRUE;

-- Tabla propia: ninguna consulta de notas (listas, búsqueda, MCP, Obsidian) puede verlas.
CREATE TABLE IF NOT EXISTS note_templates (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name text NOT NULL,
  title text NOT NULL DEFAULT '',
  content text NOT NULL DEFAULT '',
  folder_id integer REFERENCES note_groups(id) ON DELETE SET NULL,
  -- El recordatorio de la nota que sale de ella: a los N días, a esa hora de Madrid.
  reminder_days smallint CHECK (reminder_days BETWEEN 0 AND 365),
  reminder_time text CHECK (reminder_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  repeat text CHECK (repeat IN ('daily','weekly','monthly')),
  -- Cada semana, de 1 (lunes) a 7; cada mes, el día (31 es el último en los meses cortos).
  repeat_day smallint,
  repeat_time text CHECK (repeat_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  -- Desde cuándo se repite: encenderla a las 10:00 no avisa de las 8:30 de hoy.
  repeat_since timestamptz,
  is_diary boolean NOT NULL DEFAULT false,
  position integer NOT NULL DEFAULT 0,
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((reminder_days IS NULL) = (reminder_time IS NULL)),
  CHECK ((repeat IS NULL) = (repeat_time IS NULL) AND (repeat IS NULL) = (repeat_since IS NULL)),
  CHECK (CASE repeat WHEN 'weekly' THEN repeat_day IS NOT NULL AND repeat_day BETWEEN 1 AND 7
    WHEN 'monthly' THEN repeat_day IS NOT NULL AND repeat_day BETWEEN 1 AND 31
    ELSE repeat_day IS NULL END),
  -- La del diario solo es texto: su título es la fecha y no se repite ni va a otra carpeta.
  CHECK (NOT is_diary OR (folder_id IS NULL AND reminder_days IS NULL AND repeat IS NULL))
);
CREATE INDEX IF NOT EXISTS note_templates_usuario ON note_templates(user_id);
CREATE INDEX IF NOT EXISTS note_templates_carpeta ON note_templates(folder_id) WHERE folder_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS note_templates_diario ON note_templates(user_id) WHERE is_diary;

-- El aviso de una plantilla que se repite: uno por plantilla y día.
ALTER TABLE push_jobs ADD COLUMN IF NOT EXISTS template_id uuid REFERENCES note_templates(id) ON DELETE CASCADE;
ALTER TABLE push_jobs DROP CONSTRAINT IF EXISTS push_jobs_kind_check;
ALTER TABLE push_jobs ADD CONSTRAINT push_jobs_kind_check
  CHECK (kind IN ('reminder','digest','shared_new','shared_changed','template'));
ALTER TABLE push_jobs DROP CONSTRAINT IF EXISTS push_jobs_check1;
ALTER TABLE push_jobs ADD CONSTRAINT push_jobs_check1
  CHECK ((kind IN ('digest','template')) = (day IS NOT NULL));
ALTER TABLE push_jobs DROP CONSTRAINT IF EXISTS push_jobs_plantilla_check;
ALTER TABLE push_jobs ADD CONSTRAINT push_jobs_plantilla_check
  CHECK ((kind = 'template') = (template_id IS NOT NULL));
CREATE UNIQUE INDEX IF NOT EXISTS push_jobs_plantilla ON push_jobs(template_id, day) WHERE kind = 'template';
