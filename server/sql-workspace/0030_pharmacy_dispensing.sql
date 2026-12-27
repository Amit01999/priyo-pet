ALTER TABLE priyopet_workspace.invoice_lines ADD COLUMN prescription_id uuid,
 ADD COLUMN prescription_position integer,
 ADD CONSTRAINT workspace_invoice_prescription_line
 FOREIGN KEY(prescription_id,prescription_position) REFERENCES priyopet_workspace.prescription_items(prescription_id,position),
 ADD CONSTRAINT workspace_invoice_prescription_shape
 CHECK((prescription_id IS NULL AND prescription_position IS NULL) OR
  (prescription_id IS NOT NULL AND prescription_position IS NOT NULL AND medicine_id IS NOT NULL));
CREATE UNIQUE INDEX workspace_one_prescribed_line_per_invoice
 ON priyopet_workspace.invoice_lines(invoice_id,prescription_id,prescription_position) WHERE prescription_id IS NOT NULL;
CREATE TABLE priyopet_workspace.prescription_dispensing (
 prescription_id uuid NOT NULL, prescription_position integer NOT NULL,
 invoice_line_id uuid NOT NULL UNIQUE REFERENCES priyopet_workspace.invoice_lines(id),
 units integer NOT NULL CHECK(units>0), recorded_by uuid NOT NULL REFERENCES priyopet_identity.accounts(id),
 recorded_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(prescription_id,prescription_position),
 FOREIGN KEY(prescription_id,prescription_position) REFERENCES priyopet_workspace.prescription_items(prescription_id,position)
);
CREATE TRIGGER workspace_dispensing_immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON priyopet_workspace.prescription_dispensing
 FOR EACH STATEMENT EXECUTE FUNCTION priyopet_workspace.reject_history_mutation();
