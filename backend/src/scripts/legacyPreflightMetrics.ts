const count = (table: string, where: string) =>
  `SELECT count(*)::text n FROM ${table} WHERE ${where}`;
export const legacyMetricSql: Record<string, string> = {
  reset_vigentes: count('password_reset_tokens', 'used IS FALSE AND expires_at>now()'),
  reset_vencidos: count('password_reset_tokens', 'used IS FALSE AND expires_at<=now()'),
  reset_usados: count('password_reset_tokens', 'used IS TRUE'),
  reset_ambiguos: count('password_reset_tokens', 'used IS NULL OR expires_at IS NULL'),
  reset_usuario_invalido: count(
    'password_reset_tokens t',
    'NOT EXISTS(SELECT 1 FROM users u WHERE u.id=t.user_id)'
  ),
  refresh_vigentes: count('refresh_tokens', 'expires_at>now()'),
  refresh_vencidos: count('refresh_tokens', 'expires_at<=now()'),
  refresh_usuario_invalido: count(
    'refresh_tokens t',
    'NOT EXISTS(SELECT 1 FROM users u WHERE u.id=t.user_id)'
  ),
  blacklist_vigentes: count('revoked_tokens', 'expires_at>now()'),
  blacklist_vencidos: count('revoked_tokens', 'expires_at<=now()'),
  blacklist_usuario_invalido: count(
    'revoked_tokens t',
    'NOT EXISTS(SELECT 1 FROM users u WHERE u.id=t.user_id)'
  ),
};
export const legacyMetricTables: Record<string, string> = Object.fromEntries(
  Object.keys(legacyMetricSql).map(k => [
    k,
    k.startsWith('reset_')
      ? 'password_reset_tokens'
      : k.startsWith('refresh_')
        ? 'refresh_tokens'
        : 'revoked_tokens',
  ])
);
export const retiredObject = (key: string, value: unknown) =>
  /\b(?:password_reset_tokens|refresh_tokens|revoked_tokens|cleanup_expired_tokens)\b/.test(
    key + ' ' + String(value)
  );
