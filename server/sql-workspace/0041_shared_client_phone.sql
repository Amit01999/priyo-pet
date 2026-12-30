CREATE TABLE priyopet_workspace.shared_client_phone_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  phone text NOT NULL CHECK (phone ~ '^[+]8801[3-9][0-9]{8}$'),
  applicant_name text NOT NULL CHECK (length(applicant_name) BETWEEN 2 AND 160),
  target_id uuid REFERENCES priyopet_workspace.clients(id),
  target_revision integer CHECK (target_revision >= 0),
  holder_ids uuid[] NOT NULL CHECK (cardinality(holder_ids) > 0),
  evidence_reference text NOT NULL CHECK (length(evidence_reference) BETWEEN 1 AND 160),
  requested_by uuid NOT NULL REFERENCES priyopet_identity.accounts(id),
  requested_at timestamptz NOT NULL DEFAULT now(),
  decision text CHECK (decision IN ('approved','declined')),
  decided_by uuid REFERENCES priyopet_identity.accounts(id),
  decided_at timestamptz,
  revoked_by uuid REFERENCES priyopet_identity.accounts(id),
  revoked_at timestamptz,
  applied_client_id uuid REFERENCES priyopet_workspace.clients(id),
  applied_at timestamptz,
  CHECK ((target_id IS NULL) = (target_revision IS NULL)),
  CHECK ((decision IS NULL AND decided_by IS NULL AND decided_at IS NULL) OR
    (decision IS NOT NULL AND decided_by IS NOT NULL AND decided_at IS NOT NULL AND decided_by <> requested_by)),
  CHECK ((revoked_by IS NULL) = (revoked_at IS NULL)),
  CHECK ((applied_client_id IS NULL) = (applied_at IS NULL)),
  CHECK ((revoked_at IS NULL OR applied_at IS NULL) AND
    ((revoked_at IS NULL AND applied_at IS NULL) OR decision IS NOT DISTINCT FROM 'approved'))
);
CREATE UNIQUE INDEX shared_client_phone_one_open
  ON priyopet_workspace.shared_client_phone_reviews(phone,applicant_name,target_id) NULLS NOT DISTINCT
  WHERE (decision IS NULL OR decision='approved') AND revoked_at IS NULL AND applied_at IS NULL;
CREATE INDEX shared_client_phone_review_order ON priyopet_workspace.shared_client_phone_reviews(requested_at DESC,id);
CREATE INDEX shared_client_phone_operator ON priyopet_workspace.shared_client_phone_reviews(requested_by,requested_at DESC,id);
CREATE FUNCTION priyopet_workspace.protect_shared_phone_review() RETURNS trigger
  LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
  IF (NEW.id,NEW.phone,NEW.applicant_name,NEW.target_id,NEW.target_revision,NEW.holder_ids,
    NEW.evidence_reference,NEW.requested_by,NEW.requested_at) IS DISTINCT FROM
    (OLD.id,OLD.phone,OLD.applicant_name,OLD.target_id,OLD.target_revision,OLD.holder_ids,
    OLD.evidence_reference,OLD.requested_by,OLD.requested_at) THEN
    RAISE EXCEPTION 'Shared phone evidence is retained' USING ERRCODE='55000';
  END IF;
  IF OLD.decision IS NULL AND NEW.decision IS NOT NULL AND NEW.revoked_at IS NULL AND NEW.applied_at IS NULL THEN
    RETURN NEW;
  END IF;
  IF OLD.decision='approved' AND OLD.revoked_at IS NULL AND OLD.applied_at IS NULL
    AND (NEW.decision,NEW.decided_by,NEW.decided_at) IS NOT DISTINCT FROM (OLD.decision,OLD.decided_by,OLD.decided_at)
    AND (NEW.revoked_at IS NOT NULL OR NEW.applied_at IS NOT NULL) THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'Shared phone review was already decided' USING ERRCODE='55000';
END $$;
CREATE TRIGGER shared_client_phone_once BEFORE UPDATE ON priyopet_workspace.shared_client_phone_reviews
  FOR EACH ROW EXECUTE FUNCTION priyopet_workspace.protect_shared_phone_review();
CREATE TRIGGER shared_client_phone_retained BEFORE DELETE OR TRUNCATE
  ON priyopet_workspace.shared_client_phone_reviews FOR EACH STATEMENT EXECUTE FUNCTION priyopet_workspace.reject_history_mutation();
