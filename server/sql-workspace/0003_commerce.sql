CREATE TABLE priyopet_workspace.suppliers (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text NOT NULL, phone text, address text NOT NULL DEFAULT '',
 archived_at timestamptz, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE priyopet_workspace.medicines (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), sku text NOT NULL UNIQUE, barcode text UNIQUE, name text NOT NULL,
 generic_name text, strength text, base_unit text NOT NULL, selling_minor bigint NOT NULL CHECK (selling_minor BETWEEN 0 AND 7036874417766399),
 low_units integer NOT NULL DEFAULT 0 CHECK (low_units >= 0), archived_at timestamptz
);
CREATE INDEX workspace_med_search ON priyopet_workspace.medicines USING gin(name gin_trgm_ops);
CREATE TABLE priyopet_workspace.purchases (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), supplier_id uuid NOT NULL REFERENCES priyopet_workspace.suppliers(id),
 vendor_reference text NOT NULL, purchased_on date NOT NULL, recorded_by uuid NOT NULL REFERENCES priyopet_identity.accounts(id),
 created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(supplier_id,vendor_reference)
);
CREATE TABLE priyopet_workspace.stock_lots (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), medicine_id uuid NOT NULL REFERENCES priyopet_workspace.medicines(id),
 purchase_id uuid NOT NULL REFERENCES priyopet_workspace.purchases(id), lot_number text NOT NULL, expires_on date NOT NULL,
 purchase_unit text NOT NULL, units_per_purchase integer NOT NULL CHECK (units_per_purchase > 0),
 cost_minor bigint NOT NULL CHECK (cost_minor BETWEEN 0 AND 7036874417766399),
 on_hand integer NOT NULL CHECK (on_hand >= 0), state text NOT NULL CHECK (state IN ('sellable','quarantine')),
 UNIQUE(purchase_id,medicine_id,lot_number)
);
CREATE INDEX workspace_lot_fefo ON priyopet_workspace.stock_lots(medicine_id, expires_on,id) WHERE state='sellable' AND on_hand>0;
CREATE TABLE priyopet_workspace.stock_movements (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, lot_id uuid NOT NULL REFERENCES priyopet_workspace.stock_lots(id),
 operation_key text NOT NULL UNIQUE, units integer NOT NULL CHECK (units <> 0),
 kind text NOT NULL CHECK (kind IN ('purchase','sale','adjustment','return')), cost_minor bigint NOT NULL CHECK (cost_minor >= 0),
 actor uuid NOT NULL REFERENCES priyopet_identity.accounts(id), reason text NOT NULL, occurred_at timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER workspace_lot_history_immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON priyopet_workspace.stock_movements
 FOR EACH STATEMENT EXECUTE FUNCTION priyopet_workspace.reject_history_mutation();

CREATE TABLE priyopet_workspace.invoice_counters (
 business_day date PRIMARY KEY, last_number integer NOT NULL CHECK (last_number > 0)
);
CREATE TABLE priyopet_workspace.invoices (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), request_key uuid NOT NULL, request_fingerprint text NOT NULL,
 client_id uuid NOT NULL REFERENCES priyopet_workspace.clients(id), buyer_name text NOT NULL,
 status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','issued','void')), number text UNIQUE,
 subtotal_minor bigint NOT NULL CHECK (subtotal_minor BETWEEN 0 AND 7036874417766399),
 discount_minor bigint NOT NULL CHECK (discount_minor BETWEEN 0 AND subtotal_minor),
 total_minor bigint NOT NULL CHECK (total_minor = subtotal_minor - discount_minor),
 created_by uuid NOT NULL REFERENCES priyopet_identity.accounts(id), issued_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(created_by,request_key),
 CHECK ((status='draft' AND issued_at IS NULL AND number IS NULL) OR (status<>'draft' AND issued_at IS NOT NULL AND number IS NOT NULL))
);
CREATE TABLE priyopet_workspace.invoice_lines (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), invoice_id uuid NOT NULL REFERENCES priyopet_workspace.invoices(id),
 medicine_id uuid REFERENCES priyopet_workspace.medicines(id), position integer NOT NULL CHECK(position>0), label text NOT NULL,
 sku text, unit text, quantity int NOT NULL CHECK(quantity>0), unit_minor bigint NOT NULL CHECK(unit_minor>=0),
 discount_minor bigint NOT NULL CHECK(discount_minor BETWEEN 0 AND quantity*unit_minor),
 UNIQUE(invoice_id,position)
);
CREATE TABLE priyopet_workspace.invoice_allocations (
 line_id uuid NOT NULL REFERENCES priyopet_workspace.invoice_lines(id), lot_id uuid NOT NULL REFERENCES priyopet_workspace.stock_lots(id),
 units integer NOT NULL CHECK(units>0), cost_minor bigint NOT NULL CHECK(cost_minor>=0), PRIMARY KEY(line_id,lot_id)
);
CREATE TABLE priyopet_workspace.cash_sessions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), cashier uuid NOT NULL REFERENCES priyopet_identity.accounts(id),
 business_day date NOT NULL, opening_minor bigint NOT NULL CHECK(opening_minor>=0), opened_at timestamptz NOT NULL DEFAULT now(),
 expected_minor bigint, counted_minor bigint CHECK(counted_minor>=0), close_note text, closed_at timestamptz,
 CHECK((closed_at IS NULL AND counted_minor IS NULL AND expected_minor IS NULL) OR
       (closed_at IS NOT NULL AND counted_minor IS NOT NULL AND expected_minor IS NOT NULL))
);
CREATE UNIQUE INDEX workspace_one_open_drawer ON priyopet_workspace.cash_sessions(cashier) WHERE closed_at IS NULL;
CREATE TABLE priyopet_workspace.receipts (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), request_key uuid NOT NULL UNIQUE, invoice_id uuid NOT NULL REFERENCES priyopet_workspace.invoices(id),
 tender text NOT NULL CHECK(tender IN ('cash','bkash','bank')), external_reference text,
 amount_minor bigint NOT NULL CHECK(amount_minor BETWEEN 1 AND 7036874417766399),
 cashier uuid NOT NULL REFERENCES priyopet_identity.accounts(id), drawer_id uuid REFERENCES priyopet_workspace.cash_sessions(id),
 recorded_at timestamptz NOT NULL DEFAULT now(), CHECK((tender='cash' AND drawer_id IS NOT NULL AND external_reference IS NULL)
    OR (tender<>'cash' AND drawer_id IS NULL AND external_reference IS NOT NULL))
);
CREATE UNIQUE INDEX workspace_external_tender_reference ON priyopet_workspace.receipts(tender,external_reference) WHERE external_reference IS NOT NULL;
CREATE TRIGGER workspace_payments_immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON priyopet_workspace.receipts
 FOR EACH STATEMENT EXECUTE FUNCTION priyopet_workspace.reject_history_mutation();

CREATE TABLE priyopet_workspace.refund_requests (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), receipt_id uuid NOT NULL REFERENCES priyopet_workspace.receipts(id),
 requested_minor bigint NOT NULL CHECK(requested_minor>0), reason text NOT NULL,
 requested_by uuid NOT NULL REFERENCES priyopet_identity.accounts(id), requested_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE priyopet_workspace.refund_decisions (
 request_id uuid PRIMARY KEY REFERENCES priyopet_workspace.refund_requests(id),
 approver uuid NOT NULL REFERENCES priyopet_identity.accounts(id), approved boolean NOT NULL, detail text NOT NULL,
 refund_proof text UNIQUE, drawer_id uuid REFERENCES priyopet_workspace.cash_sessions(id), decided_at timestamptz NOT NULL DEFAULT now(),
 CHECK(approved = (refund_proof IS NOT NULL))
);
CREATE TRIGGER workspace_refund_decision_immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON priyopet_workspace.refund_decisions
 FOR EACH STATEMENT EXECUTE FUNCTION priyopet_workspace.reject_history_mutation();
