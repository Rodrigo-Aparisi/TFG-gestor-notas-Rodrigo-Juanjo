-- Passkeys: entrar sin escribir la contraseña. La contraseña sigue existiendo siempre.
CREATE TABLE IF NOT EXISTS passkeys (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  credential_id text NOT NULL UNIQUE,
  public_key bytea NOT NULL,
  counter bigint NOT NULL DEFAULT 0 CHECK (counter >= 0),
  transports text[] NOT NULL DEFAULT '{}',
  device_type text NOT NULL CHECK (device_type IN ('singleDevice','multiDevice')),
  backed_up boolean NOT NULL,
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 60),
  -- La de la cuenta al añadirla. Si ya no coincide, la contraseña cambió después (quizá con una
  -- versión del programa que no sabía de passkeys) y no vale.
  auth_version integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz
);
CREATE INDEX IF NOT EXISTS passkeys_usuario ON passkeys(user_id);

-- Un reto vale una vez y cinco minutos. Solo se guarda su resumen.
CREATE TABLE IF NOT EXISTS passkey_challenges (
  digest text PRIMARY KEY,
  purpose text NOT NULL CHECK (purpose IN ('add','enter')),
  user_id uuid REFERENCES users(id) ON DELETE CASCADE,
  session_id uuid REFERENCES auth_sessions(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL,
  -- Al entrar no se sabe quién es: el reto no puede apuntar a nadie.
  CHECK ((purpose = 'add') = (user_id IS NOT NULL)),
  CHECK ((purpose = 'add') = (session_id IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS passkey_challenges_caducidad ON passkey_challenges(expires_at);
CREATE INDEX IF NOT EXISTS passkey_challenges_usuario ON passkey_challenges(user_id);
CREATE INDEX IF NOT EXISTS passkey_challenges_sesion ON passkey_challenges(session_id);

-- Los avisos de seguridad salen por la cola de correo de siempre. El de cambio de correo va a la
-- dirección que la cuenta acaba de dejar, que ya no está en users: se guarda aquí, un día.
ALTER TABLE email_jobs ADD COLUMN IF NOT EXISTS to_email text;
ALTER TABLE email_jobs DROP CONSTRAINT IF EXISTS email_jobs_kind_check;
ALTER TABLE email_jobs ADD CONSTRAINT email_jobs_kind_check
  CHECK (kind IN ('reminder','password_reset','passkey_added','email_changed'));
ALTER TABLE email_jobs DROP CONSTRAINT IF EXISTS email_jobs_to_email_check;
ALTER TABLE email_jobs ADD CONSTRAINT email_jobs_to_email_check
  CHECK ((kind = 'email_changed') = (to_email IS NOT NULL));
