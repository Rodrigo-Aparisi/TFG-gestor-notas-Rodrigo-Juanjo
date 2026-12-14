LOCK TABLE users IN SHARE ROW EXCLUSIVE MODE;

DO $identity$
BEGIN
  IF EXISTS (
    SELECT 1 FROM users
    WHERE btrim(username) !~ '^[A-Za-z0-9_-]{3,50}$'
       OR btrim(email) !~* $email$^(?!\.)(?!.*\.\.)([A-Za-z0-9_'+\-\.]*)[A-Za-z0-9_+-]@([A-Za-z0-9][A-Za-z0-9\-]*\.)+[A-Za-z]{2,}$$email$
  ) OR EXISTS (
    SELECT 1 FROM users GROUP BY lower(btrim(username)) HAVING count(*) > 1
  ) OR EXISTS (
    SELECT 1 FROM users GROUP BY lower(btrim(email)) HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'identidad_bloqueada' USING ERRCODE = '23514';
  END IF;
END
$identity$;

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS username_key text GENERATED ALWAYS AS (lower(btrim(username))) STORED,
  ADD COLUMN IF NOT EXISTS email_key text GENERATED ALWAYS AS (lower(btrim(email))) STORED;
ALTER TABLE users ALTER COLUMN username_key SET NOT NULL;
ALTER TABLE users ALTER COLUMN email_key SET NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS users_username_key_unique ON users(username_key);
CREATE UNIQUE INDEX IF NOT EXISTS users_email_key_unique ON users(email_key);

DO $identity$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='users'::regclass AND conname='users_identity_valid') THEN
    ALTER TABLE users ADD CONSTRAINT users_identity_valid CHECK (
      username_key <> '' AND email_key <> ''
      AND btrim(username) ~ '^[A-Za-z0-9_-]{3,50}$'
      AND btrim(email) ~* $email$^(?!\.)(?!.*\.\.)([A-Za-z0-9_'+\-\.]*)[A-Za-z0-9_+-]@([A-Za-z0-9][A-Za-z0-9\-]*\.)+[A-Za-z]{2,}$$email$
    );
  END IF;
END
$identity$;
