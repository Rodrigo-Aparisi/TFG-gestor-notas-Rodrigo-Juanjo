LOCK TABLE users, notes, shared_notes, note_groups, note_group_items IN SHARE ROW EXCLUSIVE MODE;
DO $sharing$
BEGIN
  IF EXISTS (SELECT 1 FROM notes n WHERE n.is_deleted IS NULL
    OR (n.is_deleted AND n.deleted_at IS NULL) OR (NOT n.is_deleted AND n.deleted_at IS NOT NULL)
    OR NOT EXISTS (SELECT 1 FROM users u WHERE u.id=n.user_id))
  OR EXISTS (SELECT 1 FROM note_groups g WHERE NOT EXISTS (SELECT 1 FROM users u WHERE u.id=g.user_id))
  OR EXISTS (SELECT 1 FROM shared_notes s LEFT JOIN notes n ON n.id=s.note_id
    WHERE n.id IS NULL OR s.owner_id IS DISTINCT FROM n.user_id
      OR NOT EXISTS (SELECT 1 FROM users u WHERE u.id=s.owner_id)
      OR NOT EXISTS (SELECT 1 FROM users u WHERE u.id=s.shared_with_id)
      OR s.owner_id=s.shared_with_id OR s.can_edit IS NULL OR s.include_images IS NULL)
  OR EXISTS (SELECT 1 FROM shared_notes GROUP BY note_id,shared_with_id HAVING count(*)>1)
  OR EXISTS (SELECT 1 FROM note_group_items i LEFT JOIN notes n ON n.id=i.note_id
    LEFT JOIN note_groups g ON g.id=i.group_id WHERE n.id IS NULL OR g.id IS NULL
      OR n.user_id IS DISTINCT FROM g.user_id)
  THEN RAISE EXCEPTION 'comparticion_bloqueada' USING ERRCODE='23514'; END IF;
END
$sharing$;

DELETE FROM shared_notes s USING notes n WHERE n.id=s.note_id AND n.is_deleted IS TRUE;
ALTER TABLE notes ALTER COLUMN user_id SET NOT NULL, ALTER COLUMN is_deleted SET NOT NULL;
ALTER TABLE note_groups ALTER COLUMN user_id SET NOT NULL;
ALTER TABLE shared_notes ALTER COLUMN note_id SET NOT NULL, ALTER COLUMN owner_id SET NOT NULL,
  ALTER COLUMN shared_with_id SET NOT NULL, ALTER COLUMN can_edit SET NOT NULL,
  ALTER COLUMN include_images SET NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS notes_owner_pair ON notes(id,user_id);
CREATE UNIQUE INDEX IF NOT EXISTS personal_owner_pair ON note_groups(id,user_id);
ALTER TABLE note_group_items ADD COLUMN IF NOT EXISTS owner_id uuid;
UPDATE note_group_items i SET owner_id=g.user_id FROM note_groups g
  WHERE g.id=i.group_id AND i.owner_id IS NULL;
ALTER TABLE note_group_items ALTER COLUMN owner_id SET NOT NULL;
DO $constraints$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='notes'::regclass AND conname='notes_trash_state') THEN
    ALTER TABLE notes ADD CONSTRAINT notes_trash_state CHECK
      ((is_deleted AND deleted_at IS NOT NULL) OR (NOT is_deleted AND deleted_at IS NULL));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='shared_notes'::regclass AND conname='shared_not_self') THEN
    ALTER TABLE shared_notes ADD CONSTRAINT shared_not_self CHECK (owner_id<>shared_with_id);
    ALTER TABLE shared_notes ADD CONSTRAINT shared_note_owner FOREIGN KEY(note_id,owner_id)
      REFERENCES notes(id,user_id) ON DELETE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='note_group_items'::regclass AND conname='personal_note_owner') THEN
    ALTER TABLE note_group_items ADD CONSTRAINT personal_note_owner FOREIGN KEY(note_id,owner_id)
      REFERENCES notes(id,user_id) ON DELETE CASCADE;
    ALTER TABLE note_group_items ADD CONSTRAINT personal_group_owner FOREIGN KEY(group_id,owner_id)
      REFERENCES note_groups(id,user_id) ON DELETE CASCADE;
  END IF;
END
$constraints$;
CREATE OR REPLACE FUNCTION personal_item_owner() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
  IF NEW.owner_id IS NULL THEN
    SELECT user_id INTO NEW.owner_id FROM note_groups WHERE id=NEW.group_id FOR KEY SHARE;
  END IF;
  RETURN NEW;
END
$fn$;
DROP TRIGGER IF EXISTS personal_item_owner ON note_group_items;
CREATE TRIGGER personal_item_owner BEFORE INSERT OR UPDATE ON note_group_items
  FOR EACH ROW EXECUTE FUNCTION personal_item_owner();
CREATE OR REPLACE FUNCTION shared_active_note() RETURNS trigger LANGUAGE plpgsql AS $fn$
DECLARE note_owner uuid; trashed boolean;
BEGIN
  SELECT user_id,is_deleted INTO note_owner,trashed FROM notes WHERE id=NEW.note_id FOR UPDATE;
  IF NOT FOUND OR trashed OR note_owner IS DISTINCT FROM NEW.owner_id THEN
    RAISE EXCEPTION 'concesion_no_activa' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END
$fn$;
DROP TRIGGER IF EXISTS shared_active_note ON shared_notes;
CREATE TRIGGER shared_active_note BEFORE INSERT OR UPDATE ON shared_notes
  FOR EACH ROW EXECUTE FUNCTION shared_active_note();
CREATE OR REPLACE FUNCTION revoke_trashed_note() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
  IF NEW.is_deleted OR OLD.is_deleted THEN DELETE FROM shared_notes WHERE note_id=NEW.id; END IF;
  RETURN NEW;
END
$fn$;
DROP TRIGGER IF EXISTS revoke_trashed_note ON notes;
CREATE TRIGGER revoke_trashed_note AFTER UPDATE OF is_deleted ON notes
  FOR EACH ROW EXECUTE FUNCTION revoke_trashed_note();
DROP VIEW IF EXISTS v_shared_notes;
CREATE VIEW v_shared_notes AS
SELECT n.id,n.title,n.content,n.color,
  CASE WHEN sn.include_images IS TRUE THEN n.images ELSE ARRAY[]::text[] END AS images,
  u.username AS shared_by,sn.can_edit,sn.include_images,sn.created_at,sn.shared_with_id
FROM notes n JOIN shared_notes sn ON sn.note_id=n.id AND sn.owner_id=n.user_id
JOIN users u ON u.id=sn.owner_id WHERE n.is_deleted IS FALSE;
