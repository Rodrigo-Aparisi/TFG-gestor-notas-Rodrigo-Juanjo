-- Las casillas de las notas de grupo que nombran a una persona. El texto de la nota manda: esta
-- tabla se rehace cada vez que se guarda, y solo sirve para encontrarlas.
CREATE TABLE IF NOT EXISTS group_tasks (
  group_note_id uuid NOT NULL REFERENCES group_notes(id) ON DELETE CASCADE,
  -- Posición de la línea en el texto, desde 0.
  line integer NOT NULL CHECK (line >= 0),
  -- Sin clave ajena: comprobarla bloquearía a la persona nombrada con el grupo y la nota ya
  -- bloqueados, y ella puede estar esperando ese grupo. Borrar la cuenta las borra en su código.
  user_id uuid NOT NULL,
  due date,
  done boolean NOT NULL,
  text text NOT NULL,
  PRIMARY KEY (group_note_id, line)
);
CREATE INDEX IF NOT EXISTS group_tasks_persona ON group_tasks(user_id, done, due);

-- Lo que se quitó hace poco de una nota y ya se había avisado: cortar una tarea y pegarla en otro
-- sitio son dos guardados, y sin esto el segundo parecería una tarea nueva.
CREATE TABLE IF NOT EXISTS group_tasks_gone (
  group_note_id uuid NOT NULL REFERENCES group_notes(id) ON DELETE CASCADE,
  -- Sin clave ajena, por lo mismo que en group_tasks.
  user_id uuid NOT NULL,
  text text NOT NULL,
  gone_at timestamptz NOT NULL,
  PRIMARY KEY (group_note_id, user_id, text)
);

ALTER TABLE push_settings ADD COLUMN IF NOT EXISTS tasks boolean NOT NULL DEFAULT true;

ALTER TABLE push_jobs DROP CONSTRAINT IF EXISTS push_jobs_kind_check;
ALTER TABLE push_jobs ADD CONSTRAINT push_jobs_kind_check
  CHECK (kind IN ('reminder','digest','shared_new','shared_changed','template','proposals','task_assigned'));
ALTER TABLE push_jobs DROP CONSTRAINT IF EXISTS push_jobs_check2;
ALTER TABLE push_jobs ADD CONSTRAINT push_jobs_check2
  CHECK (num_nonnulls(note_id, group_note_id) =
    CASE WHEN kind IN ('shared_new','shared_changed','task_assigned') THEN 1 ELSE 0 END);
-- Varias tareas de la misma nota se juntan en un aviso mientras no haya salido.
CREATE UNIQUE INDEX IF NOT EXISTS push_jobs_tareas
  ON push_jobs(user_id, group_note_id) WHERE kind = 'task_assigned' AND sent_at IS NULL;
