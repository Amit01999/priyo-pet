CREATE TABLE priyopet_workspace.document_verifications (
 reference text PRIMARY KEY CHECK(reference ~ '^[a-f0-9]{64}$'), prescription_id uuid UNIQUE REFERENCES priyopet_workspace.prescriptions(id),
 invoice_id uuid UNIQUE REFERENCES priyopet_workspace.invoices(id), issued_at timestamptz NOT NULL DEFAULT now(), revoked_at timestamptz,
 CHECK(num_nonnulls(prescription_id,invoice_id)=1)
);
ALTER TABLE priyopet_workspace.data_requests ADD COLUMN reviewed_by uuid REFERENCES priyopet_identity.accounts(id);
ALTER TABLE priyopet_workspace.data_requests ADD COLUMN reviewed_at timestamptz;
ALTER TABLE priyopet_workspace.data_requests ADD COLUMN review_note text;
CREATE TABLE priyopet_workspace.emergency_notices (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), doctor_id uuid NOT NULL REFERENCES priyopet_identity.accounts(id),
 business_day date NOT NULL, created_by uuid NOT NULL REFERENCES priyopet_identity.accounts(id), created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(doctor_id,business_day)
);
