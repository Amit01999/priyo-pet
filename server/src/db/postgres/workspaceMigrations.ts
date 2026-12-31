import { readFile } from 'node:fs/promises';
import type { Pool } from 'pg';
import { hashToken } from '../../utils/tokens.js';
import { runPostgresTransaction } from './transaction.js';

const migrations = ['0001_clients.sql', '0002_clinic.sql', '0003_commerce.sql', '0004_operations.sql', '0005_product_files.sql',
    '0006_clinical_identity.sql', '0007_business_clinic_profiles.sql', '0008_document_verification.sql', '0009_delivery_suppressions.sql',
    '0010_governance_registry.sql', '0011_clinical_evidence.sql', '0012_shared_lot_stock.sql', '0013_clinical_history.sql',
    '0014_delivery_evidence.sql', '0015_refund_authorizations.sql', '0016_appointment_messages.sql', '0017_inventory_digest.sql',
    '0018_customer_privacy_requests.sql', '0019_private_document_delivery.sql', '0020_invoice_integrity.sql',
    '0021_product_refund_allocations.sql', '0022_cash_drawer_adjustments.sql', '0023_web_returns.sql',
    '0024_inventory_receiving.sql', '0025_local_automation.sql', '0026_communication_inbox.sql', '0027_mutation_audit.sql',
    '0028_private_object_mirror.sql', '0029_backup_retention.sql', '0030_pharmacy_dispensing.sql',
    '0031_customer_data_release.sql', '0032_registry_identity_details.sql', '0033_pet_intake_warning.sql',
    '0034_serverless_automation.sql', '0035_private_upload_intents.sql', '0036_customer_locale.sql', '0037_sensitive_workflow_audit.sql',
    '0038_prescription_artifacts.sql', '0039_invoice_clinic_profile.sql', '0040_doctor_signatures.sql', '0041_shared_client_phone.sql',
    '0042_commission_settlements.sql', '0043_public_clinic.sql'] as const;
export const latestWorkspaceMigration=migrations[migrations.length-1];

export async function migrateWorkspace(pool: Pool) {
  await runPostgresTransaction(pool, async ({ client }) => {
    await client.query('SELECT pg_advisory_xact_lock(30901, 6)');
    await client.query('CREATE SCHEMA IF NOT EXISTS priyopet_workspace');
    await client.query('CREATE TABLE IF NOT EXISTS priyopet_workspace.schema_versions (name text PRIMARY KEY, digest text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())');
    for (const name of migrations) {
      const text = await readFile(new URL('../../../sql-workspace/' + name, import.meta.url), 'utf8');
      const digest = hashToken(text.replace(/\r\n/g, '\n'));
      const { rows } = await client.query<{ digest: string }>('SELECT digest FROM priyopet_workspace.schema_versions WHERE name = $1', [name]);
      if (rows[0]) {
        if (rows[0].digest !== digest) throw new Error('Applied workspace migration has changed');
        continue;
      }
      await client.query(text);
      await client.query('INSERT INTO priyopet_workspace.schema_versions (name, digest) VALUES ($1,$2)', [name, digest]);
    }
  });
}
