-- Fijar, marcar o mover a la papelera no son ediciones del contenido.
-- Algunos clientes asignan updated_at explícitamente: también se corrige ese caso.
CREATE FUNCTION update_note_modified_at()
RETURNS TRIGGER AS $$
BEGIN
    IF ROW(NEW.title, NEW.content, NEW.color, NEW.images)
       IS DISTINCT FROM ROW(OLD.title, OLD.content, OLD.color, OLD.images) THEN
        NEW.updated_at = CURRENT_TIMESTAMP;
    ELSE
        NEW.updated_at = OLD.updated_at;
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER update_notes_updated_at ON notes;
CREATE TRIGGER update_notes_updated_at
    BEFORE UPDATE ON notes FOR EACH ROW EXECUTE FUNCTION update_note_modified_at();

DROP TRIGGER update_group_notes_updated_at ON group_notes;
CREATE TRIGGER update_group_notes_updated_at
    BEFORE UPDATE ON group_notes FOR EACH ROW EXECUTE FUNCTION update_note_modified_at();
