CREATE TABLE priyopet_workspace.refund_authorizations (
 request_id uuid PRIMARY KEY REFERENCES priyopet_workspace.refund_requests(id),
 authorized_by uuid NOT NULL REFERENCES priyopet_identity.accounts(id),
 detail text NOT NULL CHECK(length(btrim(detail)) BETWEEN 1 AND 160),
 authorized_at timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER workspace_refund_authorizations_immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON priyopet_workspace.refund_authorizations
 FOR EACH STATEMENT EXECUTE FUNCTION priyopet_workspace.reject_history_mutation();
