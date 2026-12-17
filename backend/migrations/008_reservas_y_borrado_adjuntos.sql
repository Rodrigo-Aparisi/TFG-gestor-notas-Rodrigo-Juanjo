LOCK TABLE attachment_budget, attachment_scopes, attachments IN SHARE ROW EXCLUSIVE MODE;
ALTER TABLE attachments ADD COLUMN pending_expires_at timestamptz;
UPDATE attachments SET pending_expires_at=created_at+interval '24 hours'
 WHERE state='pending' AND canonical_ready;
CREATE FUNCTION materialize_attachment_expiry() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.state='pending' AND NEW.canonical_ready THEN
  NEW.pending_expires_at:=coalesce(NEW.pending_expires_at,NEW.created_at+interval '24 hours');
 ELSE NEW.pending_expires_at:=NULL; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER attachment_expiry BEFORE INSERT OR UPDATE ON attachments
 FOR EACH ROW EXECUTE FUNCTION materialize_attachment_expiry();
CREATE INDEX attachment_pending_expiry ON attachments(pending_expires_at,id)
 WHERE state='pending' AND canonical_ready;
CREATE TABLE attachment_reservations (
 attachment_id uuid PRIMARY KEY REFERENCES attachments(id) ON DELETE RESTRICT,
 scope_id uuid NOT NULL REFERENCES attachment_scopes(id) ON DELETE RESTRICT,
 token uuid NOT NULL DEFAULT gen_random_uuid(),
 state text NOT NULL DEFAULT 'held' CHECK(state IN ('held','complete','reclaiming','cleaned')),
 stage text NOT NULL DEFAULT 'reserved' CHECK(stage IN ('reserved','input','output','moved')),
 logical_bytes bigint NOT NULL DEFAULT 10485760 CHECK(logical_bytes BETWEEN 0 AND 10485760),
 physical_bytes bigint NOT NULL DEFAULT 20971520 CHECK(physical_bytes BETWEEN 0 AND 20971520),
 lease_until timestamptz NOT NULL,
 updated_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
 FOREIGN KEY(attachment_id,scope_id) REFERENCES attachments(id,scope_id) ON DELETE RESTRICT
);
CREATE INDEX attachment_reservation_lease ON attachment_reservations(lease_until,attachment_id)
 WHERE state='held';
CREATE TABLE file_deletion_jobs (
 attachment_id uuid PRIMARY KEY REFERENCES attachments(id) ON DELETE RESTRICT,
 scope_id uuid NOT NULL REFERENCES attachment_scopes(id) ON DELETE RESTRICT,
 state text NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','leased','retry','done')),
 attempts integer NOT NULL DEFAULT 0 CHECK(attempts>=0),
 next_run timestamptz NOT NULL,
 lease_until timestamptz,
 lease_token uuid,
 last_error text CHECK(last_error IN ('permisos','disco','inseguro','referencia','temporal')),
 updated_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
 FOREIGN KEY(attachment_id,scope_id) REFERENCES attachments(id,scope_id) ON DELETE RESTRICT,
 CHECK((state='leased')=(lease_until IS NOT NULL AND lease_token IS NOT NULL))
);
CREATE INDEX file_deletion_due ON file_deletion_jobs(next_run,attachment_id) WHERE state<>'done';
CREATE OR REPLACE VIEW attachment_scope_usage AS
 SELECT s.id,s.kind,s.user_id,s.group_id,
 (coalesce((SELECT sum(a.bytes) FROM attachments a WHERE a.scope_id=s.id AND a.state<>'deleted'),0)
 +coalesce((SELECT sum(r.logical_bytes) FROM attachment_reservations r WHERE r.scope_id=s.id
 AND r.state IN ('held','reclaiming')),0))::bigint AS bytes,
 CASE WHEN s.kind='personal' THEN 262144000 ELSE 1073741824 END::bigint AS quota
 FROM attachment_scopes s;
CREATE VIEW attachment_storage_usage AS SELECT
 coalesce((SELECT sum(bytes) FROM attachment_inventory),0)::bigint AS original_bytes,
 coalesce((SELECT sum(bytes) FROM attachments WHERE canonical_ready AND state<>'deleted'),0)::bigint AS canonical_bytes,
 coalesce((SELECT sum(physical_bytes) FROM attachment_reservations WHERE state IN ('held','reclaiming')),0)::bigint AS reserved_bytes;
CREATE OR REPLACE FUNCTION guard_attachment_link() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE owner uuid; wanted text; s attachment_scopes; a attachments;
BEGIN
 PERFORM singleton FROM attachment_budget WHERE singleton FOR UPDATE;
 SELECT * INTO a FROM attachments WHERE id=NEW.attachment_id;
 SELECT * INTO s FROM attachment_scopes WHERE id=a.scope_id FOR UPDATE;
 IF TG_TABLE_NAME='note_attachments' THEN
  SELECT user_id INTO owner FROM notes WHERE id=NEW.note_id FOR UPDATE; wanted:='personal';
 ELSIF TG_TABLE_NAME='group_note_attachments' THEN
  SELECT group_id INTO owner FROM group_notes WHERE id=NEW.note_id FOR UPDATE; wanted:='group';
 ELSE SELECT id INTO owner FROM users WHERE id=NEW.user_id FOR UPDATE; wanted:='personal'; END IF;
 SELECT * INTO a FROM attachments WHERE id=NEW.attachment_id FOR UPDATE;
 IF owner IS NULL OR a.id IS NULL OR a.state NOT IN ('pending','active')
 OR s.kind IS DISTINCT FROM wanted
 OR (wanted='personal' AND s.user_id IS DISTINCT FROM owner)
 OR (wanted='group' AND s.group_id IS DISTINCT FROM owner)
 OR EXISTS(SELECT 1 FROM file_deletion_jobs WHERE attachment_id=a.id)
 THEN RAISE EXCEPTION 'ambito_invalido' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
