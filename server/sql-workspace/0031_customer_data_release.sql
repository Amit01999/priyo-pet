CREATE TABLE priyopet_workspace.customer_export_releases (
 request_id uuid PRIMARY KEY REFERENCES priyopet_workspace.data_requests(id),
 customer_id uuid NOT NULL REFERENCES priyopet_identity.accounts(id),
 authorized_by uuid NOT NULL REFERENCES priyopet_identity.accounts(id),
 expires_at timestamptz NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
 CHECK(expires_at>created_at)
);
CREATE TABLE priyopet_workspace.customer_export_withdrawals (
 request_id uuid PRIMARY KEY REFERENCES priyopet_workspace.customer_export_releases(request_id),
 withdrawn_by uuid NOT NULL REFERENCES priyopet_identity.accounts(id),
 withdrawn_at timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER workspace_release_immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON priyopet_workspace.customer_export_releases
 FOR EACH STATEMENT EXECUTE FUNCTION priyopet_workspace.reject_history_mutation();
CREATE TRIGGER workspace_release_withdrawal_immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON priyopet_workspace.customer_export_withdrawals
 FOR EACH STATEMENT EXECUTE FUNCTION priyopet_workspace.reject_history_mutation();
