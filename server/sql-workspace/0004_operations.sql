CREATE TABLE priyopet_workspace.consent_events (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, client_id uuid NOT NULL REFERENCES priyopet_workspace.clients(id),
 channel text NOT NULL CHECK (channel IN ('whatsapp','sms','email')), purpose text NOT NULL CHECK(purpose IN ('care_reminder','operational','marketing')),
 allowed boolean NOT NULL, staff_id uuid NOT NULL REFERENCES priyopet_identity.accounts(id), recorded_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX workspace_consent_current ON priyopet_workspace.consent_events(client_id,channel,purpose,id DESC);
CREATE TRIGGER workspace_consent_immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON priyopet_workspace.consent_events
 FOR EACH STATEMENT EXECUTE FUNCTION priyopet_workspace.reject_history_mutation();
CREATE TABLE priyopet_workspace.message_templates (
 code text NOT NULL, version integer NOT NULL CHECK(version>0), channel text NOT NULL CHECK(channel IN ('whatsapp','sms','email')),
 locale text NOT NULL CHECK(locale IN ('en-BD','bn-BD')), body text NOT NULL, provider_template text,
 approved_at timestamptz, retired_at timestamptz, PRIMARY KEY(code,channel,locale,version)
);
CREATE TABLE priyopet_workspace.message_jobs (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), client_id uuid NOT NULL REFERENCES priyopet_workspace.clients(id),
 preventive_id uuid REFERENCES priyopet_workspace.preventive_records(id), dedup_key text NOT NULL UNIQUE,
 channel text NOT NULL CHECK(channel IN ('whatsapp','sms','email')), purpose text NOT NULL CHECK(purpose IN ('care_reminder','operational','marketing')),
 template_code text NOT NULL, locale text NOT NULL CHECK(locale IN ('en-BD','bn-BD')),
 due_at timestamptz NOT NULL, status text NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','working','blocked','submitted','confirmed','failed','uncertain')),
 claim_until timestamptz, attempt_count integer NOT NULL DEFAULT 0 CHECK(attempt_count>=0), queued_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX workspace_ready_jobs ON priyopet_workspace.message_jobs(due_at,id) WHERE status='queued';
CREATE TABLE priyopet_workspace.message_attempts (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, job_id uuid NOT NULL REFERENCES priyopet_workspace.message_jobs(id),
 outcome text NOT NULL CHECK(outcome IN ('sent','blocked','failed','uncertain','confirmed')),
 provider_reference text, issued_at timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER workspace_delivery_history_immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON priyopet_workspace.message_attempts
 FOR EACH STATEMENT EXECUTE FUNCTION priyopet_workspace.reject_history_mutation();
CREATE TABLE priyopet_workspace.data_requests (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), client_id uuid NOT NULL REFERENCES priyopet_workspace.clients(id),
 kind text NOT NULL CHECK(kind IN ('export','erasure')), requested_by uuid NOT NULL REFERENCES priyopet_identity.accounts(id),
 status text NOT NULL DEFAULT 'review' CHECK(status IN ('review','declined','approved','processed')),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE priyopet_workspace.commission_rates (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), doctor_id uuid NOT NULL REFERENCES priyopet_identity.accounts(id),
 service_code text NOT NULL, basis_points int NOT NULL CHECK(basis_points BETWEEN 0 AND 10000), effective_on date NOT NULL,
 approved_by uuid NOT NULL REFERENCES priyopet_identity.accounts(id), UNIQUE(doctor_id,service_code,effective_on)
);
CREATE TABLE priyopet_workspace.commission_entries (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), line_id uuid NOT NULL REFERENCES priyopet_workspace.invoice_lines(id),
 rate_id uuid NOT NULL REFERENCES priyopet_workspace.commission_rates(id), basis_points int NOT NULL CHECK(basis_points BETWEEN 0 AND 10000),
 basis_minor bigint NOT NULL CHECK(basis_minor>=0), amount_minor bigint NOT NULL CHECK(amount_minor>=0),
 posted_at timestamptz NOT NULL DEFAULT now(), UNIQUE(line_id,rate_id)
);
CREATE TABLE priyopet_workspace.backup_runs (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), artifact_key text UNIQUE NOT NULL, digest text NOT NULL,
 verified_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(), retain_until timestamptz NOT NULL
);
