\set ON_ERROR_STOP on
\getenv profile PRIYOPET_PG_TARGET
\getenv app_role PRIYOPET_PG_APP_ROLE
\getenv app_password PRIYOPET_PG_APP_PASSWORD

\o /dev/null
SELECT set_config('priyopet.bootstrap_target', :'profile', false),
       set_config('priyopet.bootstrap_role', :'app_role', false),
       set_config('priyopet.bootstrap_password', :'app_password', false);
\o
\i /opt/priyopet/bootstrap.sql
