CREATE TABLE group_invitations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id uuid NOT NULL REFERENCES user_groups(id) ON DELETE RESTRICT,
  inviter_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  recipient_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  expires_at timestamptz NOT NULL DEFAULT (CURRENT_TIMESTAMP + interval '168 hours'),
  answered_at timestamptz,
  state text NOT NULL DEFAULT 'pendiente',
  CHECK (inviter_id <> recipient_id),
  CHECK (state IN ('pendiente','aceptada','rechazada','revocada','vencida')),
  CHECK (expires_at = created_at + interval '168 hours'),
  CHECK ((state = 'pendiente') = (answered_at IS NULL)),
  CHECK (answered_at IS NULL OR answered_at >= created_at)
);
CREATE UNIQUE INDEX group_invitations_one_pending
  ON group_invitations(group_id,recipient_id) WHERE state='pendiente';
CREATE INDEX group_invitations_recipient ON group_invitations(recipient_id,created_at,id);
CREATE INDEX group_invitations_inviter ON group_invitations(inviter_id,group_id);
