LOCK TABLE users, refresh_tokens, revoked_tokens, password_reset_tokens IN SHARE ROW EXCLUSIVE MODE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS auth_version integer NOT NULL DEFAULT 1 CHECK (auth_version > 0);
CREATE TABLE IF NOT EXISTS auth_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  auth_version integer NOT NULL CHECK (auth_version > 0),
  created_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  CHECK (expires_at > created_at AND expires_at <= created_at + interval '168 hours'),
  UNIQUE (id, expires_at)
);
CREATE INDEX IF NOT EXISTS auth_sessions_user ON auth_sessions(user_id, id);
CREATE INDEX IF NOT EXISTS auth_sessions_expiry ON auth_sessions(expires_at, id);
CREATE TABLE IF NOT EXISTS auth_refresh_digests (
  digest text PRIMARY KEY CHECK (digest ~ '^[0-9a-f]{64}$'),
  session_id uuid NOT NULL,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL,
  consumed_at timestamptz,
  successor_digest text,
  UNIQUE (digest, session_id),
  FOREIGN KEY (session_id, expires_at) REFERENCES auth_sessions(id, expires_at) ON DELETE CASCADE,
  FOREIGN KEY (successor_digest, session_id) REFERENCES auth_refresh_digests(digest, session_id) DEFERRABLE INITIALLY DEFERRED
);
CREATE UNIQUE INDEX IF NOT EXISTS auth_refresh_current ON auth_refresh_digests(session_id) WHERE consumed_at IS NULL;
CREATE INDEX IF NOT EXISTS auth_refresh_expiry ON auth_refresh_digests(expires_at, digest);
CREATE TABLE IF NOT EXISTS auth_reset_digests (
  digest text PRIMARY KEY CHECK (digest ~ '^[0-9a-f]{64}$'),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT NOW(),
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  invalidated_at timestamptz
);
CREATE INDEX IF NOT EXISTS auth_reset_user ON auth_reset_digests(user_id);
DELETE FROM refresh_tokens;
DELETE FROM revoked_tokens;
DELETE FROM password_reset_tokens;
