-- Las listas se escribían con «•». Desde ahora el texto es Markdown y la viñeta se escribe «-».
-- Solo se tocan las notas que tienen alguna, y antes se guarda su copia, que no caduca.
-- Sin el disparador, updated_at no cambia y la lista de notas conserva su orden.
ALTER TABLE notes DISABLE TRIGGER update_notes_updated_at;
ALTER TABLE group_notes DISABLE TRIGGER update_group_notes_updated_at;

INSERT INTO note_versions(note_id, title, content, origin)
SELECT id, title, content, 'before_format' FROM notes WHERE content ~ '(^|\n)[ \t]*•[ \t]';
INSERT INTO note_versions(group_note_id, title, content, origin)
SELECT id, title, content, 'before_format' FROM group_notes WHERE content ~ '(^|\n)[ \t]*•[ \t]';

WITH changed AS (
  UPDATE notes
  SET content = regexp_replace(content, '(^|\n)([ \t]*)•(?=[ \t])', '\1\2-', 'g'), version = version + 1
  WHERE content ~ '(^|\n)[ \t]*•[ \t]'
  RETURNING id, title, content
)
INSERT INTO note_versions(note_id, title, content, origin) SELECT id, title, content, 'start' FROM changed;
WITH changed AS (
  UPDATE group_notes
  SET content = regexp_replace(content, '(^|\n)([ \t]*)•(?=[ \t])', '\1\2-', 'g'), version = version + 1
  WHERE content ~ '(^|\n)[ \t]*•[ \t]'
  RETURNING id, title, content
)
INSERT INTO note_versions(group_note_id, title, content, origin) SELECT id, title, content, 'start' FROM changed;

ALTER TABLE notes ENABLE TRIGGER update_notes_updated_at;
ALTER TABLE group_notes ENABLE TRIGGER update_group_notes_updated_at;
