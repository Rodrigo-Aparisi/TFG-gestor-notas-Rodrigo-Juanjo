-- Llaves para que otro programa lea las notas de una cuenta, sin poder cambiar nada.
-- De la llave solo se guarda la huella: el texto se enseña una vez, al crearla.
CREATE TABLE read_keys (
  id uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name varchar(60) NOT NULL CHECK (btrim(name) <> ''),
  digest text NOT NULL UNIQUE CHECK (digest ~ '^[0-9a-f]{64}$'),
  all_notes boolean NOT NULL,
  reminders boolean NOT NULL,
  created_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL CHECK (expires_at > created_at),
  last_used_at timestamptz,
  CONSTRAINT read_keys_owner_pair UNIQUE (id, user_id)
);
CREATE INDEX idx_read_keys_user_id ON read_keys(user_id);

-- Las carpetas de una llave limitada. La llave y la carpeta son siempre de la misma cuenta.
CREATE TABLE read_key_folders (
  key_id uuid NOT NULL,
  folder_id integer NOT NULL,
  owner_id uuid NOT NULL,
  PRIMARY KEY (key_id, folder_id),
  FOREIGN KEY (key_id, owner_id) REFERENCES read_keys(id, user_id) ON DELETE CASCADE,
  FOREIGN KEY (folder_id, owner_id) REFERENCES note_groups(id, user_id) ON DELETE CASCADE
);
CREATE INDEX idx_read_key_folders_folder_id ON read_key_folders(folder_id);
