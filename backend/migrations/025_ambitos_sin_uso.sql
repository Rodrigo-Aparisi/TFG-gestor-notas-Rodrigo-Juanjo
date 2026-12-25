-- Al borrar una cuenta o un grupo sin imágenes, su fila de attachment_scopes se quedaba sin dueño y
-- sin nada que la usara. El código ya la borra con ellos; aquí se quitan las que quedaron de antes.
-- Las que tienen registro de imágenes, aunque estén borradas, se conservan.
DELETE FROM attachment_scopes s
 WHERE s.user_id IS NULL AND s.group_id IS NULL
 AND NOT EXISTS(SELECT 1 FROM attachments WHERE scope_id=s.id)
 AND NOT EXISTS(SELECT 1 FROM attachment_reservations WHERE scope_id=s.id)
 AND NOT EXISTS(SELECT 1 FROM file_deletion_jobs WHERE scope_id=s.id);
