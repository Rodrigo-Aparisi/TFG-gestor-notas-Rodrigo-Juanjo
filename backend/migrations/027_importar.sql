-- Traer notas de otras aplicaciones. Cada importación recuerda qué puso y cómo quedó al entrar, para
-- poder deshacerla sin tocar lo que la persona haya cambiado después.
CREATE TABLE imports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  source text NOT NULL CHECK (source IN ('keep', 'notion', 'evernote')),
  -- Lo calcula la web a partir del archivo: elegirlo otra vez sigue la misma importación.
  fingerprint text NOT NULL CHECK (char_length(fingerprint) BETWEEN 1 AND 64),
  folder_id integer REFERENCES note_groups(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  undone_at timestamptz
);
CREATE UNIQUE INDEX imports_open ON imports (user_id, source, fingerprint) WHERE undone_at IS NULL;
CREATE INDEX imports_folder ON imports (folder_id);

CREATE TABLE import_notes (
  import_id uuid NOT NULL REFERENCES imports(id) ON DELETE CASCADE,
  note_id uuid NOT NULL UNIQUE REFERENCES notes(id) ON DELETE CASCADE,
  -- Cómo estaba al entrar. Si algo de esto ya no coincide, alguien la tocó.
  version integer NOT NULL,
  updated_at timestamp NOT NULL,
  is_pinned boolean NOT NULL,
  -- Las imágenes que ya se pusieron: la que se quite después no vuelve al repetir.
  images uuid[] NOT NULL DEFAULT '{}',
  -- Si se compartió alguna vez, aunque ya no lo esté.
  was_shared boolean NOT NULL DEFAULT false,
  PRIMARY KEY (import_id, note_id)
);
