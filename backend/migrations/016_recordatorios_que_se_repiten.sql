-- reminder_recurrence existía desde el principio pero ningún código la ha escrito nunca. Pasa a ser
-- la regla de cada serie. Si hay filas, no se sabe qué significan: decide una persona.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM reminder_recurrence) THEN
    RAISE EXCEPTION 'reminder_recurrence tiene filas: revisalas antes de aplicar la 016';
  END IF;
END $$;

-- reminder_id apunta a la única fila viva de la serie (la vez pendiente que toca).
DROP INDEX idx_reminder_recurrence_reminder_id;
ALTER TABLE reminder_recurrence
  ALTER COLUMN reminder_id SET NOT NULL,
  ALTER COLUMN end_date DROP NOT NULL,
  ALTER COLUMN end_date DROP DEFAULT,
  ADD COLUMN weekdays SMALLINT[],
  ADD COLUMN anchor_day SMALLINT NOT NULL CHECK (anchor_day BETWEEN 1 AND 31),
  ADD CONSTRAINT reminder_recurrence_reminder_id_key UNIQUE (reminder_id),
  ADD CONSTRAINT reminder_recurrence_interval_check CHECK (interval_value BETWEEN 1 AND 99),
  ADD CONSTRAINT reminder_recurrence_weekdays_check CHECK (
    (frequency = 'weekly') = (weekdays IS NOT NULL)
    AND (weekdays IS NULL OR (
      cardinality(weekdays) BETWEEN 1 AND 7 AND weekdays <@ ARRAY[1,2,3,4,5,6,7]::SMALLINT[]
    ))
  );

ALTER TABLE reminders
  ADD COLUMN series_id UUID REFERENCES reminder_recurrence(id) ON DELETE SET NULL,
  -- Con hora, minutos antes; todo el día, días antes a las 9:00. NULL: 1 hora antes o el día antes.
  ADD COLUMN notice_before INTEGER CHECK (notice_before BETWEEN 0 AND 1440),
  ADD COLUMN folder_id INTEGER REFERENCES note_groups(id) ON DELETE SET NULL,
  ADD COLUMN note_id UUID REFERENCES notes(id) ON DELETE SET NULL,
  ADD COLUMN steps JSONB NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(steps) = 'array');

CREATE INDEX idx_reminders_series_id ON reminders(series_id) WHERE series_id IS NOT NULL;
CREATE INDEX idx_reminders_folder_id ON reminders(folder_id) WHERE folder_id IS NOT NULL;
CREATE INDEX idx_reminders_note_id ON reminders(note_id) WHERE note_id IS NOT NULL;
