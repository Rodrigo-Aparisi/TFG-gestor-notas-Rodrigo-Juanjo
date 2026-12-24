-- Avisos en los aparatos. El correo sigue en email_jobs; esta es una cola aparte porque un aviso puede
-- salir por los dos sitios y cada uno falla y reintenta por su cuenta.
ALTER TABLE reminders ADD COLUMN IF NOT EXISTS send_push boolean NOT NULL DEFAULT false;
-- Posponer no mueve la fecha: "dentro de una hora" no cambia la hora de una cita ni la de su serie.
ALTER TABLE reminders ADD COLUMN IF NOT EXISTS snoozed_until timestamptz;

CREATE TABLE IF NOT EXISTS push_settings (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  reminders boolean NOT NULL DEFAULT true,
  digest boolean NOT NULL DEFAULT true,
  shared_new boolean NOT NULL DEFAULT true,
  shared_changed boolean NOT NULL DEFAULT false,
  show_title boolean NOT NULL DEFAULT true
);

CREATE TABLE IF NOT EXISTS push_devices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('web','apple')),
  -- La dirección que da el navegador. Quien la tenga puede escribir a ese aparato: no sale en la API.
  endpoint text NOT NULL UNIQUE,
  p256dh text,
  auth text,
  name text NOT NULL,
  -- Sin clave ajena: las sesiones caducadas se borran solas y el aparato tiene que seguir avisando.
  session_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz NOT NULL DEFAULT now(),
  CHECK (kind <> 'web' OR (p256dh IS NOT NULL AND auth IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS push_devices_usuario ON push_devices(user_id);
CREATE INDEX IF NOT EXISTS push_devices_sesion ON push_devices(session_id);

CREATE TABLE IF NOT EXISTS push_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL CHECK (kind IN ('reminder','digest','shared_new','shared_changed')),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reminder_id uuid UNIQUE REFERENCES reminders(id) ON DELETE CASCADE,
  note_id uuid REFERENCES notes(id) ON DELETE CASCADE,
  group_note_id uuid REFERENCES group_notes(id) ON DELETE CASCADE,
  actor_id uuid REFERENCES users(id) ON DELETE SET NULL,
  day date,
  send_at timestamptz NOT NULL,
  deadline_at timestamptz NOT NULL,
  attempts integer NOT NULL DEFAULT 0,
  next_attempt_at timestamptz,
  lease_token uuid,
  lease_until timestamptz,
  sent_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((kind = 'reminder') = (reminder_id IS NOT NULL)),
  CHECK ((kind = 'digest') = (day IS NOT NULL)),
  CHECK (num_nonnulls(note_id, group_note_id) = CASE WHEN kind IN ('shared_new','shared_changed') THEN 1 ELSE 0 END)
);
CREATE INDEX IF NOT EXISTS push_jobs_pendientes ON push_jobs(next_attempt_at)
  WHERE sent_at IS NULL AND next_attempt_at IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS push_jobs_resumen ON push_jobs(user_id, day) WHERE kind = 'digest';
-- Una nota nueva avisa una vez a cada persona; los cambios, uno a la vez mientras no haya salido.
CREATE UNIQUE INDEX IF NOT EXISTS push_jobs_nueva
  ON push_jobs(user_id, COALESCE(note_id, group_note_id)) WHERE kind = 'shared_new';
CREATE UNIQUE INDEX IF NOT EXISTS push_jobs_cambios
  ON push_jobs(user_id, COALESCE(note_id, group_note_id)) WHERE kind = 'shared_changed' AND sent_at IS NULL;
CREATE INDEX IF NOT EXISTS push_jobs_nota ON push_jobs(note_id) WHERE note_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS push_jobs_nota_grupo ON push_jobs(group_note_id) WHERE group_note_id IS NOT NULL;

-- Una fila por envío y aparato. Su llave solo sirve para "Hecho" y "Más tarde" de ese recordatorio,
-- desde el propio aviso y sin abrir la sesión; aquí se guarda solo su huella.
CREATE TABLE IF NOT EXISTS push_deliveries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id uuid NOT NULL REFERENCES push_jobs(id) ON DELETE CASCADE,
  device_id uuid NOT NULL REFERENCES push_devices(id) ON DELETE CASCADE,
  reminder_id uuid REFERENCES reminders(id) ON DELETE CASCADE,
  token_digest text UNIQUE,
  -- La fecha que tenía el recordatorio al avisar: si la mueven después, la llave ya no vale.
  reminder_at timestamptz,
  send_at timestamptz NOT NULL,
  sent_at timestamptz,
  -- Lo último que se hizo con la llave: repetir la misma petición no la aplica dos veces.
  acted text,
  expires_at timestamptz NOT NULL,
  CHECK ((token_digest IS NULL) = (reminder_id IS NULL))
);
CREATE INDEX IF NOT EXISTS push_deliveries_trabajo ON push_deliveries(job_id, device_id);
CREATE INDEX IF NOT EXISTS push_deliveries_aparato ON push_deliveries(device_id);
CREATE INDEX IF NOT EXISTS push_deliveries_recordatorio ON push_deliveries(reminder_id);
CREATE INDEX IF NOT EXISTS push_deliveries_caducadas ON push_deliveries(expires_at);
