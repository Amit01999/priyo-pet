ALTER TABLE priyopet_workspace.invoices ADD COLUMN revision integer NOT NULL DEFAULT 0 CHECK(revision>=0);
CREATE FUNCTION priyopet_workspace.protect_issued_invoices() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
 IF OLD.status='issued' THEN RAISE EXCEPTION 'Issued invoices are immutable' USING ERRCODE='23514'; END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER workspace_issued_invoices_immutable BEFORE UPDATE OR DELETE ON priyopet_workspace.invoices
 FOR EACH ROW EXECUTE FUNCTION priyopet_workspace.protect_issued_invoices();
CREATE FUNCTION priyopet_workspace.protect_issued_invoice_lines() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE
 parent_id uuid;
 invoice_state text;
BEGIN
 IF TG_OP='INSERT' THEN parent_id=NEW.invoice_id; ELSE parent_id=OLD.invoice_id; END IF;
 IF TG_OP='UPDATE' AND NEW.invoice_id<>parent_id THEN
  RAISE EXCEPTION 'Invoice lines must retain their parent' USING ERRCODE='23514';
 END IF;
 SELECT status INTO invoice_state FROM priyopet_workspace.invoices WHERE id=parent_id FOR UPDATE;
 IF invoice_state='issued' THEN RAISE EXCEPTION 'Issued invoice lines are immutable' USING ERRCODE='23514'; END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER workspace_issued_invoice_lines_immutable BEFORE INSERT OR UPDATE OR DELETE ON priyopet_workspace.invoice_lines
 FOR EACH ROW EXECUTE FUNCTION priyopet_workspace.protect_issued_invoice_lines();
