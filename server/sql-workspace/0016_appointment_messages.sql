ALTER TABLE priyopet_workspace.message_jobs ADD COLUMN appointment_id uuid REFERENCES priyopet_workspace.clinic_appointments(id);
ALTER TABLE priyopet_workspace.message_jobs ADD COLUMN appointment_revision integer;
ALTER TABLE priyopet_workspace.message_jobs ADD COLUMN appointment_guard text CHECK(appointment_guard IN ('scheduled','completed'));
ALTER TABLE priyopet_workspace.message_jobs ADD CONSTRAINT workspace_message_appointment_shape CHECK(
 (appointment_id IS NULL AND appointment_revision IS NULL AND appointment_guard IS NULL) OR
 (appointment_id IS NOT NULL AND appointment_revision IS NOT NULL AND appointment_revision>=0 AND appointment_guard IS NOT NULL)
);
CREATE INDEX workspace_appointment_messages ON priyopet_workspace.message_jobs(appointment_id,appointment_revision)
 WHERE appointment_id IS NOT NULL;

ALTER TABLE priyopet_workspace.medicines ADD COLUMN catalogue_category text,
 ADD COLUMN item_type text, ADD COLUMN revision integer NOT NULL DEFAULT 0;
ALTER TABLE priyopet_workspace.suppliers ADD COLUMN revision integer NOT NULL DEFAULT 0;
