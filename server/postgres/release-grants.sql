-- Run as the release schema owner after migration. Provision the roles and
-- marker separately. Never run with a development connection.
BEGIN;
DO $guard$
BEGIN
  IF current_user <> 'priyopet_release_migrator'
     OR (SELECT count(*) FROM priyopet_environment.release_identity) <> 1
     OR NOT EXISTS (SELECT 1 FROM priyopet_environment.release_identity WHERE
       (profile = 'staging' AND current_database() = 'priyopet_release') OR
       (profile = 'production' AND current_database() = 'priyopet_production'))
  THEN
    RAISE EXCEPTION 'Unexpected release target';
  END IF;
END
$guard$;
GRANT USAGE ON SCHEMA priyopet_identity, priyopet_commerce, priyopet_sales, priyopet_campaign,
  priyopet_files, priyopet_workspace TO priyopet_release_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA priyopet_identity, priyopet_commerce,
  priyopet_sales, priyopet_campaign, priyopet_files, priyopet_workspace TO priyopet_release_runtime;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA priyopet_identity, priyopet_commerce,
  priyopet_sales, priyopet_campaign, priyopet_files, priyopet_workspace TO priyopet_release_runtime;
REVOKE INSERT, UPDATE, DELETE ON priyopet_workspace.schema_versions FROM priyopet_release_runtime;
REVOKE UPDATE, DELETE ON priyopet_workspace.audit, priyopet_identity.security_events FROM priyopet_release_runtime;
DO $$
BEGIN
  IF to_regclass('priyopet_workspace.prescription_artifacts') IS NOT NULL THEN
    REVOKE UPDATE, DELETE ON priyopet_workspace.prescription_artifacts FROM priyopet_release_runtime;
  END IF;
  IF to_regclass('priyopet_workspace.doctor_signature_versions') IS NOT NULL THEN
    REVOKE UPDATE, DELETE ON priyopet_workspace.doctor_signature_versions,
      priyopet_workspace.prescription_signature_evidence FROM priyopet_release_runtime;
    GRANT UPDATE (retired_at) ON priyopet_workspace.doctor_signature_versions TO priyopet_release_runtime;
  END IF;
  IF to_regclass('priyopet_workspace.shared_client_phone_reviews') IS NOT NULL THEN
    REVOKE UPDATE, DELETE ON priyopet_workspace.shared_client_phone_reviews FROM priyopet_release_runtime;
    GRANT UPDATE (decision, decided_by, decided_at, revoked_by, revoked_at, applied_client_id, applied_at)
      ON priyopet_workspace.shared_client_phone_reviews TO priyopet_release_runtime;
  END IF;
  IF to_regclass('priyopet_workspace.commission_settlement_requests') IS NOT NULL THEN
    REVOKE UPDATE, DELETE ON priyopet_workspace.commission_settlement_requests,
      priyopet_workspace.commission_settlement_decisions, priyopet_workspace.commission_rates,
      priyopet_workspace.commission_entries FROM priyopet_release_runtime;
  END IF;
END
$$;
COMMIT;
