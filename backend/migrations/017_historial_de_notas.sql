-- En las notas de grupo ganaba el último que guardaba, sin avisar. Ahora llevan versión, como las propias.
ALTER TABLE group_notes ADD COLUMN version INTEGER NOT NULL DEFAULT 1;

-- La fila más reciente de cada nota guarda siempre su texto actual.
CREATE TABLE note_versions (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  note_id UUID REFERENCES notes(id) ON DELETE CASCADE,
  group_note_id UUID REFERENCES group_notes(id) ON DELETE CASCADE,
  title VARCHAR(255) NOT NULL,
  content TEXT NOT NULL,
  -- NULL: la cuenta se eliminó, o la fila no la escribió nadie (origin 'start' y 'before_format').
  author_id UUID REFERENCES users(id) ON DELETE SET NULL,
  origin TEXT NOT NULL CHECK (origin IN ('start', 'edit', 'restore', 'before_format')),
  -- En las recuperadas, de cuándo era la versión que se recuperó.
  restored_from TIMESTAMPTZ,
  -- Lo más largo que llegó a ser el texto mientras se juntaban guardados. NULL: solo se ha borrado.
  peak_length INTEGER,
  started_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  saved_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT note_versions_one_note CHECK (num_nonnulls(note_id, group_note_id) = 1),
  CONSTRAINT note_versions_restored CHECK ((origin = 'restore') = (restored_from IS NOT NULL))
);
CREATE INDEX idx_note_versions_note ON note_versions(note_id, id DESC) WHERE note_id IS NOT NULL;
CREATE INDEX idx_note_versions_group_note
  ON note_versions(group_note_id, id DESC) WHERE group_note_id IS NOT NULL;
CREATE INDEX idx_note_versions_author ON note_versions(author_id);
CREATE INDEX idx_note_versions_saved_at ON note_versions(saved_at);

INSERT INTO note_versions(note_id, title, content, origin, started_at, saved_at)
SELECT id, title, coalesce(content, ''), 'start', coalesce(updated_at, now()), coalesce(updated_at, now())
FROM notes;
INSERT INTO note_versions(group_note_id, title, content, origin, started_at, saved_at)
SELECT id, title, coalesce(content, ''), 'start', coalesce(updated_at, now()), coalesce(updated_at, now())
FROM group_notes;
