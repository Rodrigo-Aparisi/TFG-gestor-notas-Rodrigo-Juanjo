-- La app de iPhone guarda su llave en el llavero del teléfono y no en una cookie. Su sesión se marca
-- al abrirla: su llave solo vale en las rutas de la app, y la de una web solo en las de la web.
ALTER TABLE auth_sessions ADD COLUMN IF NOT EXISTS app boolean NOT NULL DEFAULT false;

-- Lo mismo para lo que recibe quien acierta la contraseña y aún debe el segundo paso.
ALTER TABLE second_step_tickets ADD COLUMN IF NOT EXISTS app boolean NOT NULL DEFAULT false;
