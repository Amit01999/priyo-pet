CREATE TABLE priyopet_workspace.product_refund_allocations (
 return_id uuid PRIMARY KEY REFERENCES priyopet_workspace.product_returns(id),
 settlement_id uuid NOT NULL REFERENCES priyopet_workspace.refund_decisions(request_id),
 amount_minor bigint NOT NULL CHECK(amount_minor>0),
 allocated_by uuid NOT NULL REFERENCES priyopet_identity.accounts(id),
 reason text NOT NULL, recorded_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX workspace_product_refund_allocations_settlement ON priyopet_workspace.product_refund_allocations(settlement_id);
CREATE TRIGGER workspace_product_refund_allocations_immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON priyopet_workspace.product_refund_allocations
 FOR EACH STATEMENT EXECUTE FUNCTION priyopet_workspace.reject_history_mutation();
