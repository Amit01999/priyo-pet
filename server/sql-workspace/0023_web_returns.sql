ALTER TABLE priyopet_sales.order_lines ADD CONSTRAINT workspace_order_return_line_key UNIQUE(order_id,id);
CREATE TABLE priyopet_workspace.web_return_requests (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 order_id uuid NOT NULL REFERENCES priyopet_sales.orders(id),
 line_id uuid NOT NULL REFERENCES priyopet_sales.order_lines(id),
 request_key uuid NOT NULL,
 requested_by uuid NOT NULL REFERENCES priyopet_identity.accounts(id),
 kind text NOT NULL CHECK(kind IN ('physical_return','paid_cancellation')),
 units bigint NOT NULL CHECK(units BETWEEN 1 AND 9007199254740991),
 reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 1 AND 160),
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(requested_by,request_key),
 FOREIGN KEY(order_id,line_id) REFERENCES priyopet_sales.order_lines(order_id,id)
);
CREATE INDEX workspace_web_return_order ON priyopet_workspace.web_return_requests(order_id,line_id,id);
CREATE TABLE priyopet_workspace.web_return_intakes (
 request_id uuid PRIMARY KEY REFERENCES priyopet_workspace.web_return_requests(id),
 outcome text NOT NULL CHECK(outcome IN ('received','declined')),
 actor uuid NOT NULL REFERENCES priyopet_identity.accounts(id),
 note text NOT NULL CHECK(length(btrim(note)) BETWEEN 1 AND 160),
 recorded_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE priyopet_workspace.web_return_dispositions (
 request_id uuid PRIMARY KEY REFERENCES priyopet_workspace.web_return_requests(id),
 disposition text NOT NULL CHECK(disposition IN ('quarantine','supplier_return','discard')),
 actor uuid NOT NULL REFERENCES priyopet_identity.accounts(id),
 note text NOT NULL CHECK(length(btrim(note)) BETWEEN 1 AND 160),
 recorded_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE priyopet_workspace.web_return_decisions (
 request_id uuid PRIMARY KEY REFERENCES priyopet_workspace.web_return_requests(id),
 outcome text NOT NULL CHECK(outcome IN ('refund','credit_adjustment','declined')),
 amount_minor bigint NOT NULL CHECK(amount_minor BETWEEN 0 AND 7036874417766399),
 actor uuid NOT NULL REFERENCES priyopet_identity.accounts(id),
 note text NOT NULL CHECK(length(btrim(note)) BETWEEN 1 AND 160),
 recorded_at timestamptz NOT NULL DEFAULT now(),
 CHECK((amount_minor=0)=(outcome='declined'))
);
CREATE TABLE priyopet_workspace.web_return_postings (
 request_id uuid PRIMARY KEY REFERENCES priyopet_workspace.web_return_decisions(request_id),
 actor uuid NOT NULL REFERENCES priyopet_identity.accounts(id),
 proof text NOT NULL CHECK(length(btrim(proof)) BETWEEN 3 AND 160),
 posted_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX workspace_web_return_unique_proof ON priyopet_workspace.web_return_postings(lower(btrim(proof)));
CREATE INDEX workspace_web_return_posted ON priyopet_workspace.web_return_postings(posted_at,request_id);
DO $$
DECLARE name text;
BEGIN
 FOREACH name IN ARRAY ARRAY['web_return_requests','web_return_intakes','web_return_dispositions','web_return_decisions','web_return_postings']
 LOOP
  EXECUTE format('CREATE TRIGGER append_only BEFORE UPDATE OR DELETE OR TRUNCATE ON priyopet_workspace.%I FOR EACH STATEMENT EXECUTE FUNCTION priyopet_workspace.reject_history_mutation()',name);
 END LOOP;
END $$;
