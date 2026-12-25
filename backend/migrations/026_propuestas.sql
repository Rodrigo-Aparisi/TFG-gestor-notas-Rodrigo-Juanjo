-- Lo que un asistente propone y la persona acepta, y lo que hace solo si su llave tiene permiso.
-- Las llaves que ya existen se quedan en 'lee'. La de Obsidian escribe por su lado y no tiene niveles.
ALTER TABLE read_keys ADD COLUMN IF NOT EXISTS autonomy text NOT NULL DEFAULT 'lee';
ALTER TABLE read_keys DROP CONSTRAINT IF EXISTS read_keys_autonomia_check;
ALTER TABLE read_keys ADD CONSTRAINT read_keys_autonomia_check
  CHECK (autonomy IN ('lee','propone','apunta','escribe') AND (purpose = 'asistente' OR autonomy = 'lee'));

CREATE TABLE IF NOT EXISTS proposals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  -- La cuenta que decide. NULL en las de una nota de grupo: allí decide el grupo.
  user_id uuid REFERENCES users(id) ON DELETE CASCADE,
  -- Quien propone: una llave o una persona. Borrar la llave se lleva lo que espera; lo decidido la
  -- suelta antes y se queda con su nombre y su huella.
  key_id uuid,
  author_id uuid REFERENCES users(id) ON DELETE CASCADE,
  key_name varchar(60),
  asked_by text CHECK (asked_by ~ '^[0-9a-f]{64}$'),
  kind text NOT NULL CHECK (kind IN ('note','change','reminder')),
  reason text CHECK (char_length(reason) <= 300),
  note_id uuid REFERENCES notes(id) ON DELETE CASCADE,
  group_note_id uuid REFERENCES group_notes(id) ON DELETE CASCADE,
  folder_id integer REFERENCES note_groups(id) ON DELETE SET NULL,
  reminder_id uuid REFERENCES reminders(id) ON DELETE SET NULL,
  title text NOT NULL,
  content text,
  -- El texto del que partió. Al aceptar pasa a ser el que se sustituyó, que es al que vuelve Deshacer.
  base_title text,
  base_content text,
  base_version integer,
  -- Falso si la nota ya había cambiado al pedirlo: el texto de partida no es el que leyó el asistente.
  base_read boolean NOT NULL DEFAULT true,
  remind_at timestamptz,
  has_time boolean,
  state text NOT NULL DEFAULT 'waiting' CHECK (state IN ('waiting','accepted','rejected','undone')),
  decided_by text CHECK (decided_by IN ('person','level')),
  -- Cómo quedó la nota o el recordatorio: si ya no está así, alguien lo cambió y no se deshace.
  result_version integer,
  result_at timestamptz,
  created_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL CHECK (expires_at > created_at),
  decided_at timestamptz,
  FOREIGN KEY (key_id, user_id) REFERENCES read_keys(id, user_id) ON DELETE CASCADE,
  CONSTRAINT proposals_autor_check CHECK (num_nonnulls(key_name, author_id) = 1
    AND (key_name IS NULL) = (asked_by IS NULL)
    AND (key_id IS NULL OR key_name IS NOT NULL)),
  CONSTRAINT proposals_dueno_check CHECK ((user_id IS NULL) = (group_note_id IS NOT NULL)),
  CONSTRAINT proposals_estado_check CHECK (CASE WHEN state = 'waiting'
    THEN num_nonnulls(key_id, author_id) = 1 AND num_nonnulls(decided_at, decided_by) = 0
    ELSE key_id IS NULL AND num_nonnulls(decided_at, decided_by) = 2 END),
  CONSTRAINT proposals_tipo_check CHECK (CASE kind
    WHEN 'note' THEN content IS NOT NULL AND group_note_id IS NULL
      AND (note_id IS NULL OR state IN ('accepted','undone'))
      AND num_nonnulls(base_title, base_content, base_version, remind_at, has_time, reminder_id) = 0
    WHEN 'change' THEN content IS NOT NULL AND num_nonnulls(note_id, group_note_id) = 1
      AND num_nonnulls(base_title, base_content, base_version) = 3
      AND num_nonnulls(folder_id, remind_at, has_time, reminder_id) = 0
    ELSE num_nonnulls(remind_at, has_time) = 2 AND group_note_id IS NULL
      AND num_nonnulls(base_title, base_content, base_version) = 0 END)
);
CREATE INDEX IF NOT EXISTS proposals_esperando ON proposals(user_id, created_at, id) WHERE state = 'waiting';
CREATE INDEX IF NOT EXISTS proposals_decididas ON proposals(user_id, decided_at DESC) WHERE state <> 'waiting';
CREATE INDEX IF NOT EXISTS proposals_llave ON proposals(key_id) WHERE key_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS proposals_huella ON proposals(asked_by, created_at) WHERE asked_by IS NOT NULL;
CREATE INDEX IF NOT EXISTS proposals_autora ON proposals(author_id) WHERE author_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS proposals_nota ON proposals(note_id) WHERE note_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS proposals_nota_grupo ON proposals(group_note_id) WHERE group_note_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS proposals_carpeta ON proposals(folder_id) WHERE folder_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS proposals_recordatorio ON proposals(reminder_id) WHERE reminder_id IS NOT NULL;

-- Cuántas veces ha pedido algo cada llave en la última hora. Va aparte de las propuestas: que una
-- desaparezca (su nota se borró, por ejemplo) no le devuelve el turno.
CREATE TABLE IF NOT EXISTS proposal_asks (
  key_id uuid NOT NULL REFERENCES read_keys(id) ON DELETE CASCADE,
  asked_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS proposal_asks_llave ON proposal_asks(key_id, asked_at);

-- En el historial, la versión que puso un asistente lleva su nombre y si la aceptó la persona o el nivel.
ALTER TABLE note_versions ADD COLUMN IF NOT EXISTS proposed_by varchar(60);
ALTER TABLE note_versions ADD COLUMN IF NOT EXISTS by_level boolean NOT NULL DEFAULT false;
ALTER TABLE note_versions DROP CONSTRAINT IF EXISTS note_versions_origin_check;
ALTER TABLE note_versions ADD CONSTRAINT note_versions_origin_check
  CHECK (origin IN ('start','edit','restore','before_format','proposal'));
ALTER TABLE note_versions DROP CONSTRAINT IF EXISTS note_versions_propuesta_check;
ALTER TABLE note_versions ADD CONSTRAINT note_versions_propuesta_check
  CHECK ((origin = 'proposal') = (proposed_by IS NOT NULL) AND (origin = 'proposal' OR NOT by_level));

-- Un aviso por cada propuesta o cosa hecha.
ALTER TABLE push_jobs ADD COLUMN IF NOT EXISTS proposal_id uuid REFERENCES proposals(id) ON DELETE CASCADE;
ALTER TABLE push_jobs DROP CONSTRAINT IF EXISTS push_jobs_kind_check;
ALTER TABLE push_jobs ADD CONSTRAINT push_jobs_kind_check
  CHECK (kind IN ('reminder','digest','shared_new','shared_changed','template','proposals'));
ALTER TABLE push_jobs DROP CONSTRAINT IF EXISTS push_jobs_propuesta_check;
ALTER TABLE push_jobs ADD CONSTRAINT push_jobs_propuesta_check
  CHECK ((kind = 'proposals') = (proposal_id IS NOT NULL));
CREATE UNIQUE INDEX IF NOT EXISTS push_jobs_propuesta ON push_jobs(proposal_id) WHERE proposal_id IS NOT NULL;
