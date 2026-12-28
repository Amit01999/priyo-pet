CREATE TABLE priyopet_workspace.prescription_artifacts (
  prescription_id uuid PRIMARY KEY REFERENCES priyopet_workspace.prescriptions(id) ON DELETE RESTRICT,
  payload bytea NOT NULL CHECK (octet_length(payload) BETWEEN 5 AND 4194304 AND substring(payload FROM 1 FOR 5)=decode('255044462d','hex')),
  sha256 text NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER workspace_prescription_artifact_immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON priyopet_workspace.prescription_artifacts
  FOR EACH STATEMENT EXECUTE FUNCTION priyopet_workspace.reject_history_mutation();
