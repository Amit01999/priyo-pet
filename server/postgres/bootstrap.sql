BEGIN;
DO $bootstrap$
DECLARE
  target text := current_setting('priyopet.bootstrap_target');
  app_role text := current_setting('priyopet.bootstrap_role');
  app_password text := current_setting('priyopet.bootstrap_password');
BEGIN
  IF target NOT IN ('dev', 'test') OR current_database() <> 'priyopet_' || target
    OR app_role <> current_database() || '_app' OR length(app_password) = 0
  THEN
    RAISE EXCEPTION 'Unexpected PriyoPet bootstrap target';
  END IF;
  EXECUTE format('CREATE ROLE %I LOGIN PASSWORD %L NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS',
    app_role, app_password);
  EXECUTE format('REVOKE CONNECT, TEMP ON DATABASE %I FROM PUBLIC', current_database());
  EXECUTE format('GRANT CONNECT, CREATE ON DATABASE %I TO %I', current_database(), app_role);
END $bootstrap$;

CREATE EXTENSION pg_trgm;
CREATE EXTENSION btree_gist;
CREATE SCHEMA priyopet_environment;
CREATE TABLE priyopet_environment.identity (
  profile text PRIMARY KEY CHECK (profile IN ('dev', 'test')),
  purpose text NOT NULL CHECK (purpose = 'priyopet-phase-03b-01')
);
INSERT INTO priyopet_environment.identity
  VALUES (current_setting('priyopet.bootstrap_target'), 'priyopet-phase-03b-01');
DO $grants$
DECLARE app_role text := current_setting('priyopet.bootstrap_role');
BEGIN
  EXECUTE format('GRANT USAGE ON SCHEMA priyopet_environment TO %I', app_role);
  EXECUTE format('GRANT SELECT ON priyopet_environment.identity TO %I', app_role);
END $grants$;
COMMIT;
