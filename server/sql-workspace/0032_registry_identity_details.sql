ALTER TABLE priyopet_workspace.clients
 ADD COLUMN whatsapp_phone text CHECK (whatsapp_phone ~ '^[+]8801[3-9][0-9]{8}$'),
 ADD COLUMN notes text NOT NULL DEFAULT '' CHECK (char_length(notes)<=2000);

CREATE INDEX workspace_client_whatsapp ON priyopet_workspace.clients ((coalesce(whatsapp_phone,phone)))
 WHERE archived_at IS NULL;

ALTER TABLE priyopet_workspace.pets
 ADD COLUMN color text CHECK (char_length(btrim(color)) BETWEEN 1 AND 120),
 ADD COLUMN microchip text CHECK (char_length(btrim(microchip)) BETWEEN 1 AND 80),
 ADD COLUMN updated_at timestamptz;

ALTER TABLE priyopet_workspace.preventive_records
 DROP CONSTRAINT preventive_records_category_check,
 ADD CONSTRAINT preventive_records_category_check CHECK (category IN ('vaccination','deworming','checkup','follow_up'));
ALTER TABLE priyopet_workspace.preventive_regimens
 DROP CONSTRAINT preventive_regimens_category_check,
 ADD CONSTRAINT preventive_regimens_category_check CHECK (category IN ('vaccination','deworming','checkup','follow_up'));

CREATE VIEW priyopet_workspace.current_preventive_due AS
 SELECT r.id,r.visit_id,r.category,r.label,r.due_on,v.doctor_id,p.id AS pet_id,p.name AS pet,
        c.id AS client_id,c.name AS client,c.created_by AS intake_staff,c.locale
 FROM priyopet_workspace.preventive_records r
 JOIN priyopet_workspace.visits v ON v.id=r.visit_id AND v.finalized_at IS NOT NULL
 JOIN priyopet_workspace.clinic_appointments a ON a.id=v.appointment_id
 JOIN priyopet_workspace.pets p ON p.id=a.pet_id AND p.archived_at IS NULL
 JOIN priyopet_workspace.clients c ON c.id=p.client_id AND c.archived_at IS NULL
 WHERE r.due_on IS NOT NULL AND NOT EXISTS (
   SELECT 1 FROM priyopet_workspace.preventive_records replacing
   JOIN priyopet_workspace.visits completed ON completed.id=replacing.visit_id AND completed.finalized_at IS NOT NULL
   JOIN priyopet_workspace.clinic_appointments other ON other.id=completed.appointment_id
   WHERE other.pet_id=p.id AND replacing.category=r.category AND replacing.label=r.label
     AND replacing.id<>r.id AND replacing.administered_on>=r.due_on
 );

ALTER TABLE priyopet_workspace.prescriptions ADD COLUMN doctor_name text, ADD COLUMN patient_name text;

-- General audit views retain actor and event identity. Restricted evidence excludes client contact details,
-- administrative notes, and pet identifiers supplied by the clinic.
CREATE TRIGGER workspace_business_mutation AFTER INSERT OR UPDATE OR DELETE ON priyopet_workspace.clients
 FOR EACH ROW EXECUTE FUNCTION priyopet_workspace.audit_business_mutation('id','id,revision,archived_at');
CREATE TRIGGER workspace_business_mutation AFTER INSERT OR UPDATE OR DELETE ON priyopet_workspace.pets
 FOR EACH ROW EXECUTE FUNCTION priyopet_workspace.audit_business_mutation('id','id,revision,archived_at');
