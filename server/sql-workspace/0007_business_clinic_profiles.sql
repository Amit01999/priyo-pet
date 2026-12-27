CREATE TABLE priyopet_workspace.service_catalogue (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), code text UNIQUE NOT NULL, label text NOT NULL,
 price_minor bigint NOT NULL CHECK(price_minor BETWEEN 0 AND 7036874417766399), active boolean NOT NULL DEFAULT true
);
ALTER TABLE priyopet_workspace.invoice_lines ADD COLUMN service_id uuid REFERENCES priyopet_workspace.service_catalogue(id);
ALTER TABLE priyopet_workspace.invoices ADD COLUMN visit_id uuid REFERENCES priyopet_workspace.visits(id);
ALTER TABLE priyopet_workspace.invoice_lines ADD COLUMN shop_sku_id uuid REFERENCES priyopet_commerce.skus(id);
ALTER TABLE priyopet_workspace.invoice_lines ADD CONSTRAINT workspace_invoice_item_source
 CHECK (num_nonnulls(service_id,medicine_id,shop_sku_id) <= 1);
CREATE TABLE priyopet_workspace.doctor_profiles (
 account_id uuid PRIMARY KEY REFERENCES priyopet_identity.accounts(id),
 registration text UNIQUE NOT NULL, specialty text, updated_by uuid NOT NULL REFERENCES priyopet_identity.accounts(id),
 updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE priyopet_workspace.prescriptions ADD COLUMN doctor_registration text;
ALTER TABLE priyopet_workspace.receipts DROP CONSTRAINT receipts_tender_check;
ALTER TABLE priyopet_workspace.receipts ADD CONSTRAINT workspace_tender_check CHECK(tender IN('cash','bkash','nagad','card','bank'));

CREATE TABLE priyopet_workspace.preventive_regimens (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), category text NOT NULL CHECK(category IN('vaccination','deworming','follow_up')),
 name text NOT NULL, interval_count integer NOT NULL CHECK(interval_count BETWEEN 1 AND 1200),
 interval_unit text NOT NULL CHECK(interval_unit IN('day','month')), configured_by uuid NOT NULL REFERENCES priyopet_identity.accounts(id),
 created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(category,name)
);
ALTER TABLE priyopet_workspace.preventive_records ADD COLUMN regimen_id uuid REFERENCES priyopet_workspace.preventive_regimens(id);
ALTER TABLE priyopet_workspace.preventive_records ADD COLUMN interval_snapshot text;

CREATE TABLE priyopet_workspace.product_returns (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), request_key uuid UNIQUE NOT NULL, line_id uuid NOT NULL,
 lot_id uuid NOT NULL, units integer NOT NULL CHECK(units>0), reason text NOT NULL,
 intake_by uuid NOT NULL REFERENCES priyopet_identity.accounts(id), created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(line_id,lot_id) REFERENCES priyopet_workspace.invoice_allocations(line_id,lot_id)
);
CREATE TABLE priyopet_workspace.product_return_decisions (
 return_id uuid PRIMARY KEY REFERENCES priyopet_workspace.product_returns(id),
 decision text NOT NULL CHECK(decision IN('quarantine','supplier_return','discard')),
 reason text NOT NULL, actor uuid NOT NULL REFERENCES priyopet_identity.accounts(id), decided_at timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER workspace_product_return_decision_immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON priyopet_workspace.product_return_decisions
 FOR EACH STATEMENT EXECUTE FUNCTION priyopet_workspace.reject_history_mutation();

CREATE TABLE priyopet_workspace.consent_templates (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), locale text NOT NULL CHECK(locale IN ('bn-BD','en-BD')), code text NOT NULL,
 version integer NOT NULL CHECK(version>0), body text NOT NULL, approved_by uuid NOT NULL REFERENCES priyopet_identity.accounts(id),
 approved_at timestamptz NOT NULL DEFAULT now(), UNIQUE(code,locale,version)
);
CREATE TABLE priyopet_workspace.visit_consents (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), visit_id uuid NOT NULL REFERENCES priyopet_workspace.visits(id),
 template_id uuid NOT NULL REFERENCES priyopet_workspace.consent_templates(id), procedure text NOT NULL,
 prepared_by uuid NOT NULL REFERENCES priyopet_identity.accounts(id), created_at timestamptz NOT NULL DEFAULT now()
);
