CREATE TABLE priyopet_workspace.commission_settlement_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  entry_id uuid NOT NULL REFERENCES priyopet_workspace.commission_entries(id),
  kind text NOT NULL CHECK (kind IN ('correction','payout')),
  amount_minor bigint NOT NULL CHECK (amount_minor BETWEEN -99999999999999 AND 99999999999999 AND amount_minor <> 0),
  evidence_reference text NOT NULL CHECK (length(evidence_reference) BETWEEN 1 AND 160),
  rationale text NOT NULL CHECK (length(rationale) BETWEEN 1 AND 160),
  request_key uuid NOT NULL,
  requested_by uuid NOT NULL REFERENCES priyopet_identity.accounts(id),
  requested_at timestamptz NOT NULL DEFAULT now(),
  CHECK (kind <> 'payout' OR amount_minor > 0),
  UNIQUE (requested_by,request_key)
);
CREATE INDEX commission_settlement_entry ON priyopet_workspace.commission_settlement_requests(entry_id);
CREATE INDEX commission_settlement_queue ON priyopet_workspace.commission_settlement_requests(requested_at DESC,id);
CREATE TABLE priyopet_workspace.commission_settlement_decisions (
  request_id uuid PRIMARY KEY REFERENCES priyopet_workspace.commission_settlement_requests(id),
  decision text NOT NULL CHECK (decision IN ('posted','declined')),
  payout_reference text UNIQUE,
  decided_by uuid NOT NULL REFERENCES priyopet_identity.accounts(id),
  decided_at timestamptz NOT NULL DEFAULT now(),
  CHECK (payout_reference IS NULL OR (decision='posted' AND length(payout_reference) BETWEEN 1 AND 160))
);
CREATE FUNCTION priyopet_workspace.guard_commission_decision() RETURNS trigger
  LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE
  proposal priyopet_workspace.commission_settlement_requests%ROWTYPE;
  accrued numeric;
  corrected numeric;
  paid numeric;
BEGIN
  SELECT * INTO STRICT proposal FROM priyopet_workspace.commission_settlement_requests WHERE id=NEW.request_id;
  IF proposal.requested_by=NEW.decided_by OR
    ((proposal.kind='payout' AND NEW.decision='posted') <> (NEW.payout_reference IS NOT NULL)) THEN
    RAISE EXCEPTION 'Commission decision requires independent review and matching payout evidence' USING ERRCODE='23514';
  END IF;
  IF NEW.decision='posted' THEN
    PERFORM pg_advisory_xact_lock(30924,hashtext('commission-entry:'||proposal.entry_id::text));
    SELECT amount_minor INTO STRICT accrued FROM priyopet_workspace.commission_entries WHERE id=proposal.entry_id;
    SELECT coalesce(sum(r.amount_minor) FILTER (WHERE r.kind='correction'),0),
      coalesce(sum(r.amount_minor) FILTER (WHERE r.kind='payout'),0) INTO corrected,paid
    FROM priyopet_workspace.commission_settlement_requests r
    JOIN priyopet_workspace.commission_settlement_decisions d ON d.request_id=r.id AND d.decision='posted'
    WHERE r.entry_id=proposal.entry_id;
    IF proposal.kind='correction' THEN corrected:=corrected+proposal.amount_minor;
    ELSE paid:=paid+proposal.amount_minor;
    END IF;
    IF accrued+corrected<paid THEN RAISE EXCEPTION 'Commission payable balance changed' USING ERRCODE='23514'; END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER commission_settlement_review BEFORE INSERT ON priyopet_workspace.commission_settlement_decisions
  FOR EACH ROW EXECUTE FUNCTION priyopet_workspace.guard_commission_decision();
CREATE TRIGGER commission_settlement_request_retained BEFORE UPDATE OR DELETE OR TRUNCATE
  ON priyopet_workspace.commission_settlement_requests FOR EACH STATEMENT EXECUTE FUNCTION priyopet_workspace.reject_history_mutation();
CREATE TRIGGER commission_settlement_decision_retained BEFORE UPDATE OR DELETE OR TRUNCATE
  ON priyopet_workspace.commission_settlement_decisions FOR EACH STATEMENT EXECUTE FUNCTION priyopet_workspace.reject_history_mutation();
CREATE TRIGGER commission_rates_retained BEFORE UPDATE OR DELETE OR TRUNCATE
  ON priyopet_workspace.commission_rates FOR EACH STATEMENT EXECUTE FUNCTION priyopet_workspace.reject_history_mutation();
CREATE TRIGGER commission_entries_retained BEFORE UPDATE OR DELETE OR TRUNCATE
  ON priyopet_workspace.commission_entries FOR EACH STATEMENT EXECUTE FUNCTION priyopet_workspace.reject_history_mutation();
