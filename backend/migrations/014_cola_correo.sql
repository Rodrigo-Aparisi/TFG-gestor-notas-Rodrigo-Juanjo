CREATE TABLE email_jobs (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  kind TEXT NOT NULL CHECK (kind IN ('reminder','password_reset')),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reminder_id UUID UNIQUE REFERENCES reminders(id) ON DELETE CASCADE,
  send_at TIMESTAMPTZ NOT NULL,
  deadline_at TIMESTAMPTZ NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  next_attempt_at TIMESTAMPTZ,
  lease_token UUID,
  lease_until TIMESTAMPTZ,
  sent_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK ((kind = 'reminder') = (reminder_id IS NOT NULL))
);
CREATE UNIQUE INDEX email_jobs_reset_pendiente ON email_jobs(user_id)
  WHERE kind='password_reset' AND sent_at IS NULL;
CREATE INDEX email_jobs_pendientes ON email_jobs(next_attempt_at)
  WHERE sent_at IS NULL AND next_attempt_at IS NOT NULL;
WITH schedule AS (
  SELECT r.*,
    CASE WHEN has_time IS TRUE THEN (date_time AT TIME ZONE 'Europe/Madrid') - interval '1 hour'
      ELSE (date_time::date - 1 + time '09:00') AT TIME ZONE 'Europe/Madrid' END AS send_at,
    CASE WHEN has_time IS TRUE THEN date_time AT TIME ZONE 'Europe/Madrid'
      ELSE (date_time::date + 1)::timestamp AT TIME ZONE 'Europe/Madrid' END AS deadline_at
  FROM reminders r WHERE send_email IS TRUE AND user_id IS NOT NULL
)
INSERT INTO email_jobs(kind,user_id,reminder_id,send_at,deadline_at,next_attempt_at,sent_at)
SELECT 'reminder',user_id,id,send_at,deadline_at,
  CASE WHEN send_at > now() AND status_id=1 THEN send_at ELSE NULL END,
  CASE WHEN send_at <= now() THEN now() ELSE NULL END
FROM schedule;
