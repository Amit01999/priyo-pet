ALTER TABLE priyopet_workspace.purchases ADD COLUMN request_fingerprint text;
ALTER TABLE priyopet_workspace.purchases ADD CONSTRAINT workspace_purchase_fingerprint
 CHECK(request_fingerprint IS NULL OR request_fingerprint ~ '^[a-f0-9]{64}$');
CREATE TABLE priyopet_workspace.stock_losses (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 movement_id bigint NOT NULL UNIQUE REFERENCES priyopet_workspace.stock_movements(id),
 classification text NOT NULL CHECK(classification IN ('damaged','expired','missing','supplier_return')),
 supplier_reference text, quarantine_remaining boolean NOT NULL,
 CHECK((classification='supplier_return')=(supplier_reference IS NOT NULL))
);
CREATE TRIGGER workspace_stock_losses_immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON priyopet_workspace.stock_losses
 FOR EACH STATEMENT EXECUTE FUNCTION priyopet_workspace.reject_history_mutation();
