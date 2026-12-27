ALTER TABLE priyopet_workspace.measurements ADD COLUMN visit_id uuid REFERENCES priyopet_workspace.visits(id);
ALTER TABLE priyopet_workspace.measurements ADD COLUMN temperature_c numeric(6,3) CHECK(temperature_c IS NULL OR temperature_c>0);
ALTER TABLE priyopet_workspace.prescription_items ADD COLUMN medicine_id uuid REFERENCES priyopet_workspace.medicines(id);

CREATE TABLE priyopet_workspace.prescription_templates (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), doctor_id uuid NOT NULL REFERENCES priyopet_identity.accounts(id),
 name text NOT NULL, directions text NOT NULL DEFAULT '', items jsonb NOT NULL CHECK(jsonb_typeof(items)='array'),
 revision integer NOT NULL DEFAULT 0, archived_at timestamptz, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX workspace_prescription_template_name ON priyopet_workspace.prescription_templates(doctor_id,lower(name)) WHERE archived_at IS NULL;

CREATE TABLE priyopet_workspace.clinical_dose_rules (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), medicine_id uuid NOT NULL REFERENCES priyopet_workspace.medicines(id),
 species text NOT NULL, version integer NOT NULL CHECK(version>0), protocol text NOT NULL,
 amount_mg_per_kg numeric(18,6) NOT NULL CHECK(amount_mg_per_kg>0),
 min_kg numeric(8,3) NOT NULL CHECK(min_kg>0), max_kg numeric(8,3) NOT NULL CHECK(max_kg>=min_kg),
 maximum_mg numeric(18,6) NOT NULL CHECK(maximum_mg>0),
 proposed_by uuid NOT NULL REFERENCES priyopet_identity.accounts(id), proposed_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(medicine_id,species,version)
);
CREATE TABLE priyopet_workspace.clinical_dose_rule_decisions (
 rule_id uuid PRIMARY KEY REFERENCES priyopet_workspace.clinical_dose_rules(id),
 reviewer uuid NOT NULL REFERENCES priyopet_identity.accounts(id), approved boolean NOT NULL, evidence text NOT NULL,
 decided_at timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER workspace_dose_rules_immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON priyopet_workspace.clinical_dose_rules
 FOR EACH STATEMENT EXECUTE FUNCTION priyopet_workspace.reject_history_mutation();
CREATE TRIGGER workspace_dose_rule_decisions_immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON priyopet_workspace.clinical_dose_rule_decisions
 FOR EACH STATEMENT EXECUTE FUNCTION priyopet_workspace.reject_history_mutation();
CREATE TABLE priyopet_workspace.clinical_dose_reviews (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), rule_id uuid NOT NULL REFERENCES priyopet_workspace.clinical_dose_rules(id),
 visit_id uuid NOT NULL REFERENCES priyopet_workspace.visits(id), measurement_id uuid NOT NULL REFERENCES priyopet_workspace.measurements(id),
 doctor_id uuid NOT NULL REFERENCES priyopet_identity.accounts(id), amount_mg numeric(26,9) NOT NULL CHECK(amount_mg>0),
 confirmed_at timestamptz NOT NULL DEFAULT now(), UNIQUE(visit_id,rule_id,measurement_id,doctor_id)
);
ALTER TABLE priyopet_workspace.prescription_items ADD COLUMN dose_review_id uuid REFERENCES priyopet_workspace.clinical_dose_reviews(id);
CREATE TABLE priyopet_workspace.consent_attestations (
 consent_id uuid PRIMARY KEY REFERENCES priyopet_workspace.visit_consents(id),
 file_id uuid UNIQUE NOT NULL REFERENCES priyopet_workspace.private_files(id),
 content_digest text NOT NULL CHECK(content_digest ~ '^[a-f0-9]{64}$'),
 signed_on date NOT NULL, attested_by uuid NOT NULL REFERENCES priyopet_identity.accounts(id),
 attested_at timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER workspace_consent_attestations_immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON priyopet_workspace.consent_attestations
 FOR EACH STATEMENT EXECUTE FUNCTION priyopet_workspace.reject_history_mutation();
