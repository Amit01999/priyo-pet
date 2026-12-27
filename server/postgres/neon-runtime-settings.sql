-- Execute as the approved Neon database owner after provisioning the login roles.
BEGIN;
DO $guard$
BEGIN
  IF (SELECT count(*) FROM priyopet_environment.release_identity) <> 1
     OR NOT EXISTS (SELECT 1 FROM priyopet_environment.release_identity WHERE
       (profile = 'staging' AND current_database() = 'priyopet_release') OR
       (profile = 'production' AND current_database() = 'priyopet_production'))
     OR current_user IN ('priyopet_release_candidate','priyopet_release_runtime','priyopet_release_migrator')
  THEN
    RAISE EXCEPTION 'Unexpected role or database for runtime settings';
  END IF;
  EXECUTE format('ALTER ROLE priyopet_release_runtime IN DATABASE %I SET statement_timeout = %L', current_database(), '30s');
  EXECUTE format('ALTER ROLE priyopet_release_runtime IN DATABASE %I SET lock_timeout = %L', current_database(), '5s');
  EXECUTE format('ALTER ROLE priyopet_release_runtime IN DATABASE %I SET idle_in_transaction_session_timeout = %L', current_database(), '35s');
  IF current_database() = 'priyopet_production' THEN
    ALTER ROLE priyopet_release_candidate IN DATABASE priyopet_production SET statement_timeout = '30s';
    ALTER ROLE priyopet_release_candidate IN DATABASE priyopet_production SET lock_timeout = '5s';
    ALTER ROLE priyopet_release_candidate IN DATABASE priyopet_production SET idle_in_transaction_session_timeout = '35s';
    ALTER ROLE priyopet_release_candidate IN DATABASE priyopet_production SET default_transaction_read_only = on;
  END IF;
END
$guard$;
COMMIT;
