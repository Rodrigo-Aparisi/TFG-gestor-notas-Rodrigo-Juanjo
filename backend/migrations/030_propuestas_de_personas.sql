-- Quien solo puede leer una nota compartida propone un cambio y lo decide su dueño; en un grupo lo
-- propone cualquier miembro y lo decide otra persona que pueda editar la nota. La tabla de propuestas ya guardaba a la persona y la nota de grupo
-- (026); aquí va lo que faltaba. Un servidor anterior sigue funcionando con esto aplicado: no ve las
-- propuestas de personas.

-- Una esperando por persona y nota: enviar otra sustituye la anterior.
CREATE UNIQUE INDEX IF NOT EXISTS proposals_una_por_persona ON proposals(author_id, note_id)
  WHERE state = 'waiting' AND author_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS proposals_una_por_miembro ON proposals(author_id, group_note_id)
  WHERE state = 'waiting' AND author_id IS NOT NULL;

-- En un grupo puede decidir más de una persona: aquí queda cuál, por su cuenta y nunca por su nombre.
ALTER TABLE proposals ADD COLUMN IF NOT EXISTS decider_id uuid REFERENCES users(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS proposals_decidio ON proposals(decider_id) WHERE decider_id IS NOT NULL;

-- El tope por hora cuenta también a las personas, cada una por su lado.
ALTER TABLE proposal_asks ALTER COLUMN key_id DROP NOT NULL;
ALTER TABLE proposal_asks ADD COLUMN IF NOT EXISTS author_id uuid REFERENCES users(id) ON DELETE CASCADE;
ALTER TABLE proposal_asks DROP CONSTRAINT IF EXISTS proposal_asks_autor_check;
ALTER TABLE proposal_asks ADD CONSTRAINT proposal_asks_autor_check CHECK (num_nonnulls(key_id, author_id) = 1);
CREATE INDEX IF NOT EXISTS proposal_asks_autora ON proposal_asks(author_id, asked_at)
  WHERE author_id IS NOT NULL;

-- La persona que propuso una versión se guarda por su cuenta y nunca por su nombre: si la borra, no
-- queda nada suyo. Una versión 'proposal' sin asistente ni persona es de una cuenta eliminada.
ALTER TABLE note_versions ADD COLUMN IF NOT EXISTS proposer_id uuid REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE note_versions DROP CONSTRAINT IF EXISTS note_versions_propuesta_check;
ALTER TABLE note_versions ADD CONSTRAINT note_versions_propuesta_check CHECK (
  (origin = 'proposal' OR num_nonnulls(proposed_by, proposer_id) = 0)
  AND num_nonnulls(proposed_by, proposer_id) <= 1
  AND (proposed_by IS NOT NULL OR NOT by_level));
CREATE INDEX IF NOT EXISTS note_versions_propuso ON note_versions(proposer_id) WHERE proposer_id IS NOT NULL;

-- Un aviso a cada persona que puede decidirla y otro a quien propuso cuando se decide.
CREATE UNIQUE INDEX IF NOT EXISTS push_jobs_propuesta_persona ON push_jobs(proposal_id, user_id)
  WHERE proposal_id IS NOT NULL;
DROP INDEX IF EXISTS push_jobs_propuesta;
