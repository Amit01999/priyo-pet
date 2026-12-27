ALTER TABLE priyopet_workspace.pet_alerts ADD COLUMN category text NOT NULL DEFAULT 'other'
 CHECK(category IN ('allergy','behavior','other'));
ALTER TABLE priyopet_workspace.pet_alerts ADD CONSTRAINT workspace_red_alerts
 CHECK(category='other' OR severity='critical');
ALTER TABLE priyopet_workspace.clinic_appointments ADD COLUMN appointment_type text
 CHECK(appointment_type IS NULL OR length(btrim(appointment_type)) BETWEEN 1 AND 160);

ALTER TABLE priyopet_workspace.prescriptions ADD COLUMN predecessor_id uuid;
ALTER TABLE priyopet_workspace.prescriptions ADD CONSTRAINT workspace_prescription_visit_id_unique UNIQUE(visit_id,id);
ALTER TABLE priyopet_workspace.prescriptions ADD CONSTRAINT workspace_prescription_predecessor
 FOREIGN KEY(visit_id,predecessor_id) REFERENCES priyopet_workspace.prescriptions(visit_id,id);
WITH versions AS (
 SELECT id,lag(id) OVER(PARTITION BY visit_id ORDER BY version) AS predecessor_id FROM priyopet_workspace.prescriptions
)
UPDATE priyopet_workspace.prescriptions p SET predecessor_id=v.predecessor_id
 FROM versions v WHERE p.id=v.id AND v.predecessor_id IS NOT NULL;

CREATE FUNCTION priyopet_workspace.protect_issued_prescription() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
 IF OLD.issued_at IS NOT NULL THEN
  RAISE EXCEPTION 'Issued prescriptions are immutable' USING ERRCODE='23514';
 END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER workspace_issued_prescription_immutable BEFORE UPDATE OR DELETE ON priyopet_workspace.prescriptions
 FOR EACH ROW EXECUTE FUNCTION priyopet_workspace.protect_issued_prescription();

CREATE FUNCTION priyopet_workspace.protect_issued_prescription_lines() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE
 parent_id uuid;
 issued timestamptz;
BEGIN
 IF TG_OP='INSERT' THEN parent_id=NEW.prescription_id; ELSE parent_id=OLD.prescription_id; END IF;
 IF TG_OP='UPDATE' AND NEW.prescription_id<>parent_id THEN
  RAISE EXCEPTION 'Prescription lines must retain their parent' USING ERRCODE='23514';
 END IF;
 SELECT p.issued_at INTO issued FROM priyopet_workspace.prescriptions p WHERE id=parent_id FOR UPDATE;
 IF issued IS NOT NULL THEN RAISE EXCEPTION 'Issued prescription lines are immutable' USING ERRCODE='23514'; END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER workspace_issued_prescription_lines_immutable BEFORE INSERT OR UPDATE OR DELETE ON priyopet_workspace.prescription_items
 FOR EACH ROW EXECUTE FUNCTION priyopet_workspace.protect_issued_prescription_lines();
