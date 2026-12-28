-- Run after the release migrations as the commissioned release migrator.
-- The backup role also needs SELECT on the release marker, granted by its owner.
BEGIN;
DO $guard$
BEGIN
  IF current_user <> 'priyopet_release_migrator'
     OR (SELECT count(*) FROM priyopet_environment.release_identity) <> 1
     OR NOT EXISTS (SELECT 1 FROM priyopet_environment.release_identity WHERE
       (profile = 'staging' AND current_database() = 'priyopet_release') OR
       (profile = 'production' AND current_database() = 'priyopet_production'))
  THEN
    RAISE EXCEPTION 'Unexpected backup grant target';
  END IF;
END
$guard$;
GRANT USAGE ON SCHEMA priyopet, drizzle, priyopet_identity, priyopet_files, priyopet_commerce, priyopet_sales,
  priyopet_campaign, priyopet_workspace, priyopet_campaign_migrations, priyopet_commerce_migrations,
  priyopet_identity_migrations, priyopet_sales_migrations TO priyopet_release_backup;
GRANT SELECT ON ALL TABLES IN SCHEMA priyopet, drizzle, priyopet_identity, priyopet_files, priyopet_commerce, priyopet_sales,
  priyopet_campaign, priyopet_workspace, priyopet_campaign_migrations, priyopet_commerce_migrations,
  priyopet_identity_migrations, priyopet_sales_migrations TO priyopet_release_backup;
GRANT SELECT ON ALL SEQUENCES IN SCHEMA priyopet, drizzle, priyopet_identity, priyopet_files, priyopet_commerce, priyopet_sales,
  priyopet_campaign, priyopet_workspace, priyopet_campaign_migrations, priyopet_commerce_migrations,
  priyopet_identity_migrations, priyopet_sales_migrations TO priyopet_release_backup;
COMMIT;
