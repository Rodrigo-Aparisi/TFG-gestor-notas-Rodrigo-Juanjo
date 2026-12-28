-- Segundo paso al entrar: un código de seis cifras de una aplicación (TOTP, RFC 6238) o uno de
-- rescate. Está apagado en cada cuenta hasta que la persona lo enciende.
CREATE TABLE IF NOT EXISTS second_steps (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  -- Cifrado con la clave del servidor (SECOND_STEP_KEY): 12 bytes de iv, 16 de sello y el secreto.
  secret bytea NOT NULL,
  -- La última ventana de 30 segundos gastada: el mismo código no vale dos veces.
  last_window bigint,
  -- Códigos fallados de esta cuenta, vengan de donde vengan, hasta failures_until.
  failures integer NOT NULL DEFAULT 0 CHECK (failures >= 0),
  failures_until timestamptz,
  -- Sin fecha está a medio encender y no protege nada: caduca en setup_expires_at.
  enabled_at timestamptz,
  setup_expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Los de rescate se enseñan una vez y valen una vez. Solo se guarda su resumen.
-- Borrar la fila de second_steps se lleva también sus códigos y sus vales.
CREATE TABLE IF NOT EXISTS second_step_rescue (
  user_id uuid NOT NULL REFERENCES second_steps(user_id) ON DELETE CASCADE,
  digest text NOT NULL,
  used_at timestamptz,
  PRIMARY KEY (user_id, digest)
);

-- Lo que recibe quien acierta la contraseña mientras no dé el segundo paso. No abre nada.
CREATE TABLE IF NOT EXISTS second_step_tickets (
  digest text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES second_steps(user_id) ON DELETE CASCADE,
  auth_version integer NOT NULL,
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  expires_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS second_step_tickets_caducidad ON second_step_tickets(expires_at);
CREATE INDEX IF NOT EXISTS second_step_tickets_usuario ON second_step_tickets(user_id);

-- Con qué segundo paso se autorizó añadir una passkey. Si entre medias se enciende, ya no vale.
ALTER TABLE passkey_challenges ADD COLUMN IF NOT EXISTS second_step_at timestamptz;

ALTER TABLE email_jobs DROP CONSTRAINT IF EXISTS email_jobs_kind_check;
ALTER TABLE email_jobs ADD CONSTRAINT email_jobs_kind_check
  CHECK (kind IN ('reminder','password_reset','passkey_added','email_changed',
    'second_step_on','second_step_off','second_step_blocked'));
