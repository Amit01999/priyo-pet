CREATE TABLE priyopet_workspace.cash_adjustments (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), request_key uuid UNIQUE NOT NULL,
 drawer_id uuid NOT NULL REFERENCES priyopet_workspace.cash_sessions(id),
 delta_minor bigint NOT NULL CHECK(delta_minor<>0 AND abs(delta_minor)<=7036874417766399),
 requested_by uuid NOT NULL REFERENCES priyopet_identity.accounts(id), reason text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX workspace_cash_adjustments_drawer ON priyopet_workspace.cash_adjustments(drawer_id,id);
CREATE TRIGGER workspace_cash_adjustments_immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON priyopet_workspace.cash_adjustments
 FOR EACH STATEMENT EXECUTE FUNCTION priyopet_workspace.reject_history_mutation();
CREATE TABLE priyopet_workspace.cash_adjustment_decisions (
 request_id uuid PRIMARY KEY REFERENCES priyopet_workspace.cash_adjustments(id), approved boolean NOT NULL,
 decided_by uuid NOT NULL REFERENCES priyopet_identity.accounts(id), reason text NOT NULL, decided_at timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER workspace_cash_adjustment_decisions_immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON priyopet_workspace.cash_adjustment_decisions
 FOR EACH STATEMENT EXECUTE FUNCTION priyopet_workspace.reject_history_mutation();
