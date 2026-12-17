LOCK TABLE users, user_groups, group_members, group_notes IN SHARE ROW EXCLUSIVE MODE;
DO $$ BEGIN
 IF EXISTS (
  SELECT 1 FROM user_groups g WHERE
   NOT EXISTS(SELECT 1 FROM users u WHERE u.id=g.owner_id)
   OR (SELECT count(*) FROM group_members m WHERE m.group_id=g.id AND m.role='owner')<>1
   OR NOT EXISTS(SELECT 1 FROM group_members m WHERE m.group_id=g.id AND m.user_id=g.owner_id AND m.role='owner')
 ) OR EXISTS(SELECT 1 FROM group_notes n WHERE NOT EXISTS(SELECT 1 FROM user_groups g WHERE g.id=n.group_id))
 THEN RAISE EXCEPTION 'propiedad_grupo_incoherente' USING ERRCODE='23514'; END IF;
END $$;
ALTER TABLE user_groups DROP CONSTRAINT user_groups_owner_id_fkey;
ALTER TABLE user_groups ALTER COLUMN owner_id SET NOT NULL;
ALTER TABLE user_groups ADD CONSTRAINT user_groups_owner_id_fkey
 FOREIGN KEY(owner_id) REFERENCES users(id) ON DELETE RESTRICT;
ALTER TABLE group_notes DROP CONSTRAINT group_notes_user_id_fkey;
ALTER TABLE group_notes ALTER COLUMN user_id DROP NOT NULL;
ALTER TABLE group_notes ADD CONSTRAINT group_notes_user_id_fkey
 FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE SET NULL;
CREATE UNIQUE INDEX group_members_one_owner ON group_members(group_id) WHERE role='owner';
CREATE FUNCTION check_group_owner() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE ids uuid[]; gid uuid; owner uuid;
BEGIN
 IF TG_TABLE_NAME='user_groups' THEN
  ids:=ARRAY[CASE WHEN TG_OP<>'DELETE' THEN NEW.id END, CASE WHEN TG_OP<>'INSERT' THEN OLD.id END];
 ELSE
  ids:=ARRAY[CASE WHEN TG_OP<>'DELETE' THEN NEW.group_id END, CASE WHEN TG_OP<>'INSERT' THEN OLD.group_id END];
 END IF;
 FOR gid IN SELECT DISTINCT x FROM unnest(ids) x WHERE x IS NOT NULL ORDER BY x LOOP
  SELECT owner_id INTO owner FROM user_groups WHERE id=gid FOR UPDATE;
  IF FOUND AND ((SELECT count(*) FROM group_members WHERE group_id=gid AND role='owner')<>1
   OR NOT EXISTS(SELECT 1 FROM group_members WHERE group_id=gid AND user_id=owner AND role='owner'))
  THEN RAISE EXCEPTION 'propiedad_grupo_incoherente' USING ERRCODE='23514'; END IF;
 END LOOP;
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER group_owner_matches AFTER INSERT OR UPDATE OR DELETE ON user_groups
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_group_owner();
CREATE CONSTRAINT TRIGGER member_owner_matches AFTER INSERT OR UPDATE OR DELETE ON group_members
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_group_owner();
CREATE OR REPLACE VIEW v_group_notes AS
 SELECT gn.id,gn.title,gn.content,gn.user_id,
 coalesce(u.username,'Cuenta eliminada')::varchar(255) AS created_by_username,
 gn.group_id,gn.is_pinned,gn.color,gn.images,gn.created_at,gn.updated_at,ug.name AS group_name
 FROM group_notes gn LEFT JOIN users u ON gn.user_id=u.id
 JOIN user_groups ug ON gn.group_id=ug.id;
