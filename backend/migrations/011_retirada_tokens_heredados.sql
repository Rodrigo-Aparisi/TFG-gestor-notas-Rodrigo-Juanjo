LOCK TABLE users, refresh_tokens, revoked_tokens, password_reset_tokens IN SHARE ROW EXCLUSIVE MODE;
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM refresh_tokens) OR EXISTS(SELECT 1 FROM revoked_tokens)
 OR EXISTS(SELECT 1 FROM password_reset_tokens) THEN
  RAISE EXCEPTION 'tokens_heredados_no_vacios' USING ERRCODE='23514';
 END IF;
END $$;
DROP FUNCTION cleanup_expired_tokens();
DROP TABLE refresh_tokens;
DROP TABLE revoked_tokens;
DROP TABLE password_reset_tokens;
