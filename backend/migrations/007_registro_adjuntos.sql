LOCK TABLE users, user_groups, notes, group_notes IN SHARE ROW EXCLUSIVE MODE;
CREATE TABLE IF NOT EXISTS attachment_scopes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL CHECK (kind IN ('personal','group')),
  user_id uuid UNIQUE REFERENCES users(id) ON DELETE SET NULL,
  group_id uuid UNIQUE REFERENCES user_groups(id) ON DELETE SET NULL,
  CHECK ((kind='personal' AND group_id IS NULL) OR (kind='group' AND user_id IS NULL))
);
CREATE TABLE IF NOT EXISTS attachment_budget (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  max_bytes bigint CHECK (max_bytes > 0),
  reserve_bytes bigint CHECK (reserve_bytes >= 0),
  CHECK ((max_bytes IS NULL) = (reserve_bytes IS NULL))
);
INSERT INTO attachment_budget(singleton) VALUES(true) ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS attachment_inventory (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  physical_id text UNIQUE NOT NULL,
  paths text[] NOT NULL,
  bytes bigint NOT NULL CHECK (bytes >= 0),
  fingerprint text CHECK(fingerprint IS NULL OR fingerprint ~ '^[0-9a-f]{64}$'),
  category text NOT NULL CHECK (category IN ('regular','symlink','nonregular','unreadable','missing','unsafe')),
  inspection jsonb,
  phase text NOT NULL DEFAULT 'discovered' CHECK (phase IN ('discovered','inspected','registered','associated','quarantined')),
  reason text CHECK(reason IN ('decision_operador','decision_parcial','datos_no_admitidos')),
  skip_reason text CHECK(skip_reason='borrado_en_curso'),
  updated_at timestamptz NOT NULL,
  CHECK (cardinality(paths)>0)
);
CREATE TABLE IF NOT EXISTS attachments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  object_key uuid UNIQUE NOT NULL DEFAULT gen_random_uuid(),
  inventory_id uuid UNIQUE REFERENCES attachment_inventory(id) ON DELETE RESTRICT,
  scope_id uuid REFERENCES attachment_scopes(id) ON DELETE RESTRICT,
  uploader_id uuid REFERENCES users(id) ON DELETE SET NULL,
  bytes bigint NOT NULL DEFAULT 0 CHECK (bytes>=0),
  format text CHECK (format IN ('jpeg','png','webp','gif')),
  width integer CHECK (width>0), height integer CHECK (height>0),
  state text NOT NULL CHECK (state IN ('reserved','pending','active','quarantine','deletion_pending','deleted')),
  canonical_ready boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL, updated_at timestamptz NOT NULL,
  CHECK (state NOT IN ('pending','active') OR scope_id IS NOT NULL),
  CHECK (state<>'active' OR (canonical_ready AND format IN ('jpeg','png','webp') AND width IS NOT NULL AND height IS NOT NULL)),
  CHECK (NOT canonical_ready OR bytes<=10485760),
  UNIQUE(id,scope_id)
);
CREATE TABLE IF NOT EXISTS note_attachments (
  note_id uuid NOT NULL REFERENCES notes(id) ON DELETE RESTRICT,
  attachment_id uuid NOT NULL REFERENCES attachments(id) ON DELETE RESTRICT,
  position integer NOT NULL CHECK(position BETWEEN 0 AND 9),
  PRIMARY KEY(note_id,attachment_id), UNIQUE(note_id,position)
);
CREATE TABLE IF NOT EXISTS group_note_attachments (
  note_id uuid NOT NULL REFERENCES group_notes(id) ON DELETE RESTRICT,
  attachment_id uuid NOT NULL REFERENCES attachments(id) ON DELETE RESTRICT,
  position integer NOT NULL CHECK(position BETWEEN 0 AND 9),
  PRIMARY KEY(note_id,attachment_id), UNIQUE(note_id,position)
);
CREATE TABLE IF NOT EXISTS profile_attachments (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE RESTRICT,
  attachment_id uuid NOT NULL REFERENCES attachments(id) ON DELETE RESTRICT,
  position integer NOT NULL DEFAULT 0 CHECK(position=0)
);
CREATE TABLE IF NOT EXISTS attachment_legacy_refs (
  source text NOT NULL CHECK(source IN ('notas','grupos','perfiles')),
  target_id uuid NOT NULL,
  position integer NOT NULL CHECK(position>=0),
  owner_id uuid,
  raw_ref text,
  inventory_id uuid REFERENCES attachment_inventory(id) ON DELETE RESTRICT,
  category text NOT NULL CHECK(category IN ('relativa_admitida','absoluta_admitida','absoluta_no_admitida','esquema_no_http','path_inseguro','formato_no_reconocido')),
  PRIMARY KEY(source,target_id,position)
);
CREATE TABLE IF NOT EXISTS attachment_quarantine_decisions (
  target_kind text NOT NULL CHECK(target_kind IN ('referencia','objeto')),
  target_key text NOT NULL,
  inventory_id uuid NOT NULL REFERENCES attachment_inventory(id) ON DELETE RESTRICT,
  action text NOT NULL CHECK(action='cuarentena'),
  reason text NOT NULL DEFAULT 'decision_operador' CHECK(reason='decision_operador'),
  applied_at timestamptz NOT NULL,
  PRIMARY KEY(target_kind,target_key)
);
CREATE INDEX IF NOT EXISTS attachment_refs_inventory ON attachment_legacy_refs(inventory_id);
CREATE INDEX IF NOT EXISTS attachments_scope ON attachments(scope_id,id);
CREATE INDEX IF NOT EXISTS attachment_inventory_phase ON attachment_inventory(phase,id);
CREATE FUNCTION guard_attachment_state() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.object_key<>OLD.object_key OR NEW.inventory_id IS DISTINCT FROM OLD.inventory_id
     OR NEW.scope_id IS DISTINCT FROM OLD.scope_id THEN
    RAISE EXCEPTION 'adjunto_inmutable' USING ERRCODE='23514';
  END IF;
  IF NEW.state<>OLD.state AND NOT (
    (OLD.state='reserved' AND NEW.state IN ('pending','quarantine','deletion_pending')) OR
    (OLD.state='pending' AND NEW.state IN ('active','quarantine','deletion_pending')) OR
    (OLD.state='active' AND NEW.state IN ('quarantine','deletion_pending')) OR
    (OLD.state='quarantine' AND NEW.state='deletion_pending') OR
    (OLD.state='deletion_pending' AND NEW.state='deleted')
  ) THEN RAISE EXCEPTION 'transicion_invalida' USING ERRCODE='23514'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER attachment_state BEFORE UPDATE ON attachments FOR EACH ROW EXECUTE FUNCTION guard_attachment_state();
CREATE FUNCTION retain_attachment_key() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'conservar_clave' USING ERRCODE='23514';
END $$;
CREATE TRIGGER attachment_tombstone BEFORE DELETE ON attachments FOR EACH ROW EXECUTE FUNCTION retain_attachment_key();
CREATE FUNCTION guard_attachment_link() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE owner uuid; wanted text; s attachment_scopes; a attachments;
BEGIN
  PERFORM singleton FROM attachment_budget WHERE singleton FOR UPDATE;
  IF TG_TABLE_NAME='note_attachments' THEN
    SELECT user_id INTO owner FROM notes WHERE id=NEW.note_id FOR UPDATE;
    wanted:='personal';
  ELSIF TG_TABLE_NAME='group_note_attachments' THEN
    SELECT group_id INTO owner FROM group_notes WHERE id=NEW.note_id FOR UPDATE;
    wanted:='group';
  ELSE
    SELECT id INTO owner FROM users WHERE id=NEW.user_id FOR UPDATE;
    wanted:='personal';
  END IF;
  SELECT * INTO a FROM attachments WHERE id=NEW.attachment_id FOR UPDATE;
  SELECT * INTO s FROM attachment_scopes WHERE id=a.scope_id FOR UPDATE;
  IF owner IS NULL OR a.id IS NULL OR a.state NOT IN ('pending','active') OR s.kind IS DISTINCT FROM wanted
     OR (wanted='personal' AND s.user_id IS DISTINCT FROM owner)
     OR (wanted='group' AND s.group_id IS DISTINCT FROM owner) THEN
    RAISE EXCEPTION 'ambito_invalido' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER note_attachment_scope BEFORE INSERT OR UPDATE ON note_attachments FOR EACH ROW EXECUTE FUNCTION guard_attachment_link();
CREATE TRIGGER group_attachment_scope BEFORE INSERT OR UPDATE ON group_note_attachments FOR EACH ROW EXECUTE FUNCTION guard_attachment_link();
CREATE TRIGGER profile_attachment_scope BEFORE INSERT OR UPDATE ON profile_attachments FOR EACH ROW EXECUTE FUNCTION guard_attachment_link();
CREATE FUNCTION guard_attachment_owner() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_TABLE_NAME='notes' THEN
    IF NEW.user_id IS DISTINCT FROM OLD.user_id AND EXISTS(SELECT 1 FROM note_attachments WHERE note_id=OLD.id) THEN
      RAISE EXCEPTION 'ambito_inmutable' USING ERRCODE='23514';
    END IF;
  ELSIF TG_TABLE_NAME='group_notes' THEN
    IF NEW.group_id IS DISTINCT FROM OLD.group_id AND EXISTS(SELECT 1 FROM group_note_attachments WHERE note_id=OLD.id) THEN
      RAISE EXCEPTION 'ambito_inmutable' USING ERRCODE='23514';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER note_attachment_owner BEFORE UPDATE OF user_id ON notes FOR EACH ROW EXECUTE FUNCTION guard_attachment_owner();
CREATE TRIGGER group_attachment_owner BEFORE UPDATE OF group_id ON group_notes FOR EACH ROW EXECUTE FUNCTION guard_attachment_owner();
CREATE FUNCTION guard_attachment_scope_owner() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.kind<>OLD.kind OR
     (NEW.user_id IS NOT NULL AND NEW.user_id IS DISTINCT FROM OLD.user_id) OR
     (NEW.group_id IS NOT NULL AND NEW.group_id IS DISTINCT FROM OLD.group_id) THEN
    RAISE EXCEPTION 'ambito_inmutable' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER attachment_scope_owner BEFORE UPDATE ON attachment_scopes FOR EACH ROW EXECUTE FUNCTION guard_attachment_scope_owner();
CREATE VIEW attachment_scope_usage AS
 SELECT s.id,s.kind,s.user_id,s.group_id,
 coalesce(sum(a.bytes) FILTER(WHERE a.state<>'deleted'),0)::bigint AS bytes,
 CASE WHEN s.kind='personal' THEN 262144000 ELSE 1073741824 END::bigint AS quota
 FROM attachment_scopes s LEFT JOIN attachments a ON a.scope_id=s.id GROUP BY s.id;
CREATE VIEW attachment_physical_usage AS
 SELECT coalesce(sum(bytes),0)::bigint AS original_bytes FROM attachment_inventory;
