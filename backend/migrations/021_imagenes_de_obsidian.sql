-- Qué imágenes ha puesto ya el programa de Obsidian en cada nota. Si alguien quita una desde la web,
-- el programa vuelve a preguntar por ella y así se sabe que no hay que ponerla otra vez.
CREATE TABLE obsidian_images (
  note_id uuid NOT NULL REFERENCES notes(id) ON DELETE CASCADE,
  image_id uuid NOT NULL,
  PRIMARY KEY (note_id, image_id)
);
