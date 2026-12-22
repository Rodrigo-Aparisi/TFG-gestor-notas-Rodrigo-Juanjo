-- Conserva el ajuste más reciente; a igualdad de fecha, el id mayor.
DELETE FROM settings WHERE id IN (
  SELECT id FROM (
    SELECT id, row_number() OVER (
      PARTITION BY user_id ORDER BY updated_at DESC NULLS LAST, id DESC
    ) AS position FROM settings
  ) ranked WHERE position > 1
);
ALTER TABLE settings ADD CONSTRAINT settings_user_id_unique UNIQUE (user_id);
