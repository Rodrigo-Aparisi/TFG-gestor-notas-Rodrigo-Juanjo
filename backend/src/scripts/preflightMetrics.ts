import { resolveLegacy } from '../attachments/inventory';
import { z } from 'zod';
const count = (from: string, where = 'true') =>
  'SELECT count(*)::text AS n FROM ' + from + ' WHERE ' + where;
const classes = (expression: string, accounts: boolean) =>
  'SELECT ' +
  (accounts ? 'coalesce(sum(n),0)' : 'count(*)') +
  '::text AS n FROM (SELECT count(*) AS n FROM users GROUP BY ' +
  expression +
  ' HAVING count(*) > 1) d';
export const emailPattern = z.regexes.email.source;
export const invitationMetricTables: Record<string, string> = {
  invitaciones_pendiente: 'group_invitations',
  invitaciones_aceptada: 'group_invitations',
  invitaciones_rechazada: 'group_invitations',
  invitaciones_revocada: 'group_invitations',
  invitaciones_vencida: 'group_invitations',
};
export const metricSql: Record<string, string> = {
  migraciones: '',
  checksums_inesperados: '',
  objetos_ausentes: '',
  errores_bd: '',
  errores_disco: '',
  errores_decodificador: '',
  usuarios: count('users'),
  notas_activas: count('notes', 'is_deleted IS FALSE'),
  notas_papelera: count('notes', 'is_deleted IS TRUE'),
  notas_estado_nulo: count('notes', 'is_deleted IS NULL'),
  concesiones: count('shared_notes'),
  grupos: count('user_groups'),
  membresias: count('group_members'),
  invitaciones_pendiente: count(
    'group_invitations',
    "state='pendiente' AND expires_at>CURRENT_TIMESTAMP"
  ),
  invitaciones_aceptada: count('group_invitations', "state='aceptada'"),
  invitaciones_rechazada: count('group_invitations', "state='rechazada'"),
  invitaciones_revocada: count('group_invitations', "state='revocada'"),
  invitaciones_vencida: count(
    'group_invitations',
    "state='vencida' OR (state='pendiente' AND expires_at<=CURRENT_TIMESTAMP)"
  ),

  notas_grupo: count('group_notes'),
  grupos_personales: count('note_groups'),
  asociaciones_personales: count('note_group_items'),
  perfiles_con_imagen: count('users', "profile_image IS NOT NULL AND profile_image <> ''"),
  nombres_minusculas_clases: classes('lower(username)', false),
  nombres_minusculas_cuentas: classes('lower(username)', true),
  nombres_recortados_clases: classes('lower(btrim(username))', false),
  nombres_recortados_cuentas: classes('lower(btrim(username))', true),
  nombres_vacios: count('users', "btrim(username) = ''"),
  nombres_espacios: count('users', 'username <> btrim(username)'),
  nombres_invalidos: count('users', "btrim(username) !~ '^[A-Za-z0-9_-]{3,50}$'"),
  correos_clases: classes('lower(btrim(email))', false),
  correos_cuentas: classes('lower(btrim(email))', true),
  correos_vacios: count('users', "btrim(email) = ''"),
  correos_espacios: count('users', 'email <> btrim(email)'),
  correos_invalidos: count('users', 'btrim(email) !~* $1'),
  concesiones_papelera: count(
    'shared_notes s JOIN notes n ON n.id=s.note_id',
    'n.is_deleted IS TRUE'
  ),
  concesiones_propietario_distinto: count(
    'shared_notes s JOIN notes n ON n.id=s.note_id',
    's.owner_id IS DISTINCT FROM n.user_id'
  ),
  concesiones_nota_invalida: count(
    'shared_notes s',
    'NOT EXISTS (SELECT 1 FROM notes n WHERE n.id=s.note_id)'
  ),
  concesiones_propietario_invalido: count(
    'shared_notes s',
    'NOT EXISTS (SELECT 1 FROM users u WHERE u.id=s.owner_id)'
  ),
  concesiones_destinatario_invalido: count(
    'shared_notes s',
    'NOT EXISTS (SELECT 1 FROM users u WHERE u.id=s.shared_with_id)'
  ),
  concesiones_propias: count('shared_notes', 'owner_id=shared_with_id'),
  concesiones_can_edit_nulo: count('shared_notes', 'can_edit IS NULL'),
  concesiones_include_images_nulo: count('shared_notes', 'include_images IS NULL'),
  concesiones_pares_duplicados: count(
    '(SELECT note_id,shared_with_id FROM shared_notes GROUP BY note_id,shared_with_id HAVING count(*)>1) d'
  ),
  notas_propietario_invalido: count(
    'notes n',
    'NOT EXISTS (SELECT 1 FROM users u WHERE u.id=n.user_id)'
  ),
  personales_propietario_invalido: count(
    'note_groups g',
    'NOT EXISTS (SELECT 1 FROM users u WHERE u.id=g.user_id)'
  ),
  asociaciones_nota_invalida: count(
    'note_group_items i',
    'NOT EXISTS (SELECT 1 FROM notes n WHERE n.id=i.note_id)'
  ),
  asociaciones_grupo_invalido: count(
    'note_group_items i',
    'NOT EXISTS (SELECT 1 FROM note_groups g WHERE g.id=i.group_id)'
  ),
  asociaciones_propietario_distinto: count(
    'note_group_items i JOIN notes n ON n.id=i.note_id JOIN note_groups g ON g.id=i.group_id',
    'n.user_id IS DISTINCT FROM g.user_id'
  ),
  activas_con_fecha: count('notes', 'is_deleted IS FALSE AND deleted_at IS NOT NULL'),
  papelera_sin_fecha: count('notes', 'is_deleted IS TRUE AND deleted_at IS NULL'),
  grupos_propietario_invalido: count(
    'user_groups g',
    'NOT EXISTS (SELECT 1 FROM users u WHERE u.id=g.owner_id)'
  ),
  grupos_sin_membresia_propietario: count(
    'user_groups g',
    'NOT EXISTS (SELECT 1 FROM group_members m WHERE m.group_id=g.id AND m.user_id=g.owner_id)'
  ),
  grupos_rol_propietario_incorrecto: count(
    'user_groups g',
    "EXISTS (SELECT 1 FROM group_members m WHERE m.group_id=g.id AND m.user_id=g.owner_id AND m.role <> 'owner')"
  ),
  grupos_cero_owner: count(
    'user_groups g',
    "(SELECT count(*) FROM group_members m WHERE m.group_id=g.id AND m.role='owner')=0"
  ),
  grupos_varios_owner: count(
    'user_groups g',
    "(SELECT count(*) FROM group_members m WHERE m.group_id=g.id AND m.role='owner')>1"
  ),
  grupos_owner_ajeno: count(
    'user_groups g',
    "EXISTS (SELECT 1 FROM group_members m WHERE m.group_id=g.id AND m.role='owner' AND m.user_id IS DISTINCT FROM g.owner_id)"
  ),
  membresias_usuario_invalido: count(
    'group_members m',
    'NOT EXISTS (SELECT 1 FROM users u WHERE u.id=m.user_id)'
  ),
  membresias_grupo_invalido: count(
    'group_members m',
    'NOT EXISTS (SELECT 1 FROM user_groups g WHERE g.id=m.group_id)'
  ),
  membresias_pares_duplicados: count(
    '(SELECT group_id,user_id FROM group_members GROUP BY group_id,user_id HAVING count(*)>1) d'
  ),
  autoria_grupo_invalido: count(
    'group_notes n',
    'NOT EXISTS (SELECT 1 FROM user_groups g WHERE g.id=n.group_id)'
  ),
  autoria_usuario_invalido: count(
    'group_notes n',
    'n.user_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM users u WHERE u.id=n.user_id)'
  ),
  autoria_cuenta_eliminada: count('group_notes', 'user_id IS NULL'),
  autoria_fuera_grupo: count(
    'group_notes n',
    'EXISTS (SELECT 1 FROM users u WHERE u.id=n.user_id) AND NOT EXISTS (SELECT 1 FROM group_members m WHERE m.group_id=n.group_id AND m.user_id=n.user_id)'
  ),
  cuentas_propietarias: count(
    'users u',
    'EXISTS (SELECT 1 FROM user_groups g WHERE g.owner_id=u.id)'
  ),
  reset_vigentes: count('password_reset_tokens', 'used IS FALSE AND expires_at>now()'),
  reset_vencidos: count('password_reset_tokens', 'used IS FALSE AND expires_at<=now()'),
  reset_usados: count('password_reset_tokens', 'used IS TRUE'),
  reset_ambiguos: count('password_reset_tokens', 'used IS NULL OR expires_at IS NULL'),
  reset_digests_vigentes: count(
    'auth_reset_digests',
    'used_at IS NULL AND invalidated_at IS NULL AND expires_at>now()'
  ),
  reset_digests_vencidos: count(
    'auth_reset_digests',
    'used_at IS NULL AND invalidated_at IS NULL AND expires_at<=now()'
  ),
  reset_digests_usados: count('auth_reset_digests', 'used_at IS NOT NULL'),
  reset_digests_invalidados: count('auth_reset_digests', 'invalidated_at IS NOT NULL'),
  reset_digests_ambiguos: count(
    'auth_reset_digests',
    "expires_at<=created_at OR expires_at>created_at+interval '1 hour'"
  ),
  reset_digests_usuario_invalido: count(
    'auth_reset_digests r',
    'NOT EXISTS (SELECT 1 FROM users u WHERE u.id=r.user_id)'
  ),
  notas_mas_diez_referencias: count('notes', 'cardinality(images)>10'),
  grupos_mas_diez_referencias: count('group_notes', 'cardinality(images)>10'),
};
for (const [prefix, table] of [
  ['refresh', 'refresh_tokens'],
  ['blacklist', 'revoked_tokens'],
  ['reset', 'password_reset_tokens'],
]) {
  metricSql[prefix + '_usuario_invalido'] = count(
    table + ' t',
    'NOT EXISTS (SELECT 1 FROM users u WHERE u.id=t.user_id)'
  );
  if (prefix !== 'reset') {
    metricSql[prefix + '_vigentes'] = count(table, 'expires_at>now()');
    metricSql[prefix + '_vencidos'] = count(table, 'expires_at<=now()');
  }
}
export const resetMetricTables: Record<string, string> = {
  reset_vigentes: 'password_reset_tokens',
  reset_vencidos: 'password_reset_tokens',
  reset_usados: 'password_reset_tokens',
  reset_ambiguos: 'password_reset_tokens',
  reset_usuario_invalido: 'password_reset_tokens',
  reset_digests_vigentes: 'auth_reset_digests',
  reset_digests_vencidos: 'auth_reset_digests',
  reset_digests_usados: 'auth_reset_digests',
  reset_digests_invalidados: 'auth_reset_digests',
  reset_digests_ambiguos: 'auth_reset_digests',
  reset_digests_usuario_invalido: 'auth_reset_digests',
};
export const referenceCategories = [
  'relativa_admitida',
  'absoluta_admitida',
  'absoluta_no_admitida',
  'esquema_no_http',
  'path_inseguro',
  'formato_no_reconocido',
] as const;
for (const [source, table, column] of [
  ['notas', 'notes', 'images'],
  ['grupos', 'group_notes', 'images'],
  ['perfiles', 'users', 'profile_image'],
]) {
  const array =
    source === 'perfiles'
      ? 'CASE WHEN profile_image IS NULL THEN ARRAY[]::text[] ELSE ARRAY[profile_image] END'
      : column;
  metricSql[source + '_referencias'] =
    'SELECT count(*)::text AS n FROM ' + table + ', unnest(' + array + ') r';
  metricSql[source + '_arrays_nulos'] =
    source === 'perfiles'
      ? 'SELECT count(*)::text AS n FROM users WHERE false'
      : count(table, column + ' IS NULL');
  metricSql[source + '_arrays_elementos_nulos'] = count(
    table,
    'array_position(' + array + ',NULL) IS NOT NULL'
  );
  metricSql[source + '_referencias_vacias'] =
    'SELECT count(*)::text AS n FROM ' + table + ', unnest(' + array + ") r WHERE btrim(r)=''";
  for (const category of referenceCategories) {
    metricSql[source + '_' + category] = '';
  }
}
export const attachmentBaseMetricKeys = [
  'local_presentes',
  'local_ausentes',
  'local_ilegibles',
  'local_symlink_escape',
  'objetos_referenciados_unicos',
  'repeticiones_mismo_elemento',
  'objetos_varias_notas_mismo_ambito',
  'objetos_varias_cuentas',
  'objetos_varios_grupos',
  'objetos_ambitos_mixtos',
  ...['personales', 'grupo', 'perfiles', 'otros'].flatMap(c => [
    'archivos_regulares_' + c,
    'bytes_' + c,
  ]),
  ...['referenciados', 'sin_referencia', 'temporales'].flatMap(c => [
    'archivos_' + c,
    'bytes_' + c,
  ]),
  'enlaces_simbolicos',
  'entradas_no_regulares',
  'archivos_ilegibles',
  ...[
    'jpeg',
    'png',
    'webp',
    'gif',
    'animacion',
    'no_admitido',
    'corrupto',
    'limite_recursos',
  ].flatMap(c => ['objetos_' + c, 'bytes_' + c]),
  'objetos_mayores_10mib',
  'objetos_mayores_24mp',
  'objetos_dimension_mayor_8192',
  'objetos_metadatos',
  'objetos_canonicos_mayores_10mib',
  'bytes_canonicos_previstos',
  ...['cuentas', 'grupos'].flatMap(c => [
    c + '_consumo_cero',
    c + '_dentro_cuota',
    c + '_sobre_cuota',
  ]),
  'bytes_personales_asignables',
  'bytes_grupo_asignables',
  'bytes_ambiguos',
  'capacidad_bytes_totales',
  'capacidad_bytes_libres',
  'bytes_margen_operativo',
  'bytes_originales_necesarios',
  'bytes_canonicos_necesarios',
  'bytes_temporales_necesarios',
  'bytes_copia_mismo_dispositivo',
  'archivos_cambiados',
  'referencias_no_resueltas',
  'lecturas_fallidas',
];
export const deferredMetrics = attachmentBaseMetricKeys;
export function classifyReference(
  value: string,
  origins: string[],
  source: 'notas' | 'grupos' | 'perfiles' = 'notas'
): (typeof referenceCategories)[number] {
  return resolveLegacy(value, origins, source).category;
}
