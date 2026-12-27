-- Execute as the approved database owner in priyopet_release, using Neon direct TLS.
-- Provision the two restricted login roles through an authorized secret store first.
BEGIN;
DO $guard$
BEGIN
  IF current_database() <> 'priyopet_release'
     OR (SELECT count(*) FROM priyopet_environment.release_identity) <> 1
     OR current_user IN ('priyopet_release_runtime','priyopet_release_migrator')
  THEN
    RAISE EXCEPTION 'Unexpected role or database for runtime settings';
  END IF;
END
$guard$;
ALTER ROLE priyopet_release_runtime IN DATABASE priyopet_release SET statement_timeout = '30s';
ALTER ROLE priyopet_release_runtime IN DATABASE priyopet_release SET lock_timeout = '5s';
ALTER ROLE priyopet_release_runtime IN DATABASE priyopet_release SET idle_in_transaction_session_timeout = '35s';
COMMIT;
