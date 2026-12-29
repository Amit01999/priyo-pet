CREATE TABLE priyopet_workspace.doctor_signature_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  doctor_id uuid NOT NULL REFERENCES priyopet_workspace.doctor_profiles(account_id),
  png bytea NOT NULL CHECK (octet_length(png) BETWEEN 1 AND 1048576),
  sha256 text NOT NULL CHECK (sha256 = encode(sha256(png),'hex')),
  created_at timestamptz NOT NULL DEFAULT now(),
  retired_at timestamptz CHECK(retired_at IS NULL OR retired_at>=created_at)
);
CREATE UNIQUE INDEX doctor_signature_current ON priyopet_workspace.doctor_signature_versions(doctor_id)
  WHERE retired_at IS NULL;
CREATE TABLE priyopet_workspace.prescription_signature_evidence (
  prescription_id uuid PRIMARY KEY REFERENCES priyopet_workspace.prescriptions(id),
  signature_id uuid NOT NULL REFERENCES priyopet_workspace.doctor_signature_versions(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE FUNCTION priyopet_workspace.guard_signature_version() RETURNS trigger
  LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
  IF TG_OP='UPDATE' AND TG_TABLE_NAME='doctor_signature_versions' THEN
    IF OLD.retired_at IS NULL AND NEW.retired_at IS NOT NULL AND
      (NEW.id,NEW.doctor_id,NEW.png,NEW.sha256,NEW.created_at) IS NOT DISTINCT FROM
      (OLD.id,OLD.doctor_id,OLD.png,OLD.sha256,OLD.created_at) THEN RETURN NEW; END IF;
  END IF;
  RAISE EXCEPTION 'Signature evidence is retained';
END $$;
CREATE TRIGGER doctor_signature_immutable BEFORE UPDATE OR DELETE ON priyopet_workspace.doctor_signature_versions
  FOR EACH ROW EXECUTE FUNCTION priyopet_workspace.guard_signature_version();
CREATE TRIGGER prescription_signature_immutable BEFORE UPDATE OR DELETE ON priyopet_workspace.prescription_signature_evidence
  FOR EACH ROW EXECUTE FUNCTION priyopet_workspace.guard_signature_version();
CREATE FUNCTION priyopet_workspace.guard_prescription_signature_owner() RETURNS trigger
  LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
  PERFORM s.id FROM priyopet_workspace.doctor_signature_versions s JOIN priyopet_workspace.prescriptions p
    ON p.id=NEW.prescription_id AND p.author_id=s.doctor_id
    WHERE s.id=NEW.signature_id AND p.issued_at IS NOT NULL FOR SHARE OF s;
  IF NOT FOUND THEN RAISE EXCEPTION 'Prescription signature must belong to its issuing doctor'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER prescription_signature_owner BEFORE INSERT ON priyopet_workspace.prescription_signature_evidence
  FOR EACH ROW EXECUTE FUNCTION priyopet_workspace.guard_prescription_signature_owner();
