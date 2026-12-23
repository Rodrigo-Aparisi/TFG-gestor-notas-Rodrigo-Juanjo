-- Para qué es cada llave. La de un asistente solo lee; la de Obsidian también escribe.
-- Las que ya había son de asistente: ninguna gana permisos.
ALTER TABLE read_keys
  ADD COLUMN purpose text NOT NULL DEFAULT 'asistente'
    CHECK (purpose IN ('asistente', 'obsidian')),
  ADD CONSTRAINT read_keys_obsidian_sin_recordatorios
    CHECK (purpose <> 'obsidian' OR NOT reminders);
