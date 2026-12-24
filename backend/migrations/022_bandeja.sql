-- Lo que se guarda deprisa (compartido desde otra app, notas rápidas) espera en la bandeja hasta que
-- alguien le da un sitio. Es un dato de la nota y no texto: no sube la versión ni cambia la fecha.
ALTER TABLE notes ADD COLUMN IF NOT EXISTS inbox boolean NOT NULL DEFAULT false;
