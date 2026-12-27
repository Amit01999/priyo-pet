CREATE TABLE priyopet_workspace.doctor_schedules (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), doctor_id uuid NOT NULL REFERENCES priyopet_identity.accounts(id),
 starts_at timestamptz NOT NULL, ends_at timestamptz NOT NULL, disabled_at timestamptz,
 created_by uuid NOT NULL REFERENCES priyopet_identity.accounts(id),
 CHECK (ends_at > starts_at), UNIQUE(id, doctor_id),
 EXCLUDE USING gist (doctor_id WITH =, tstzrange(starts_at, ends_at, '[)') WITH &&) WHERE (disabled_at IS NULL)
);
CREATE TABLE priyopet_workspace.clinic_appointments (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), schedule_id uuid NOT NULL, doctor_id uuid NOT NULL,
 pet_id uuid NOT NULL REFERENCES priyopet_workspace.pets(id), starts_at timestamptz NOT NULL, ends_at timestamptz NOT NULL,
 status text NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled','checked_in','in_consultation','completed','cancelled','no_show')),
 reason text NOT NULL CHECK (length(reason) <= 1000), revision integer NOT NULL DEFAULT 0,
 created_by uuid NOT NULL REFERENCES priyopet_identity.accounts(id), created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY (schedule_id,doctor_id) REFERENCES priyopet_workspace.doctor_schedules(id,doctor_id),
 CHECK (ends_at > starts_at), CHECK (revision >= 0),
 EXCLUDE USING gist (doctor_id WITH =, tstzrange(starts_at, ends_at, '[)') WITH &&) WHERE (status IN ('scheduled','checked_in','in_consultation','completed')),
 EXCLUDE USING gist (pet_id WITH =, tstzrange(starts_at, ends_at, '[)') WITH &&) WHERE (status IN ('scheduled','checked_in','in_consultation','completed'))
);
CREATE INDEX workspace_appointments_queue ON priyopet_workspace.clinic_appointments(starts_at,status);
CREATE TABLE priyopet_workspace.appointment_history (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, appointment_id uuid NOT NULL REFERENCES priyopet_workspace.clinic_appointments(id),
 actor uuid NOT NULL REFERENCES priyopet_identity.accounts(id), status text NOT NULL,
 starts_at timestamptz NOT NULL, ends_at timestamptz NOT NULL, occurred_at timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER workspace_appointment_history_immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON priyopet_workspace.appointment_history
 FOR EACH STATEMENT EXECUTE FUNCTION priyopet_workspace.reject_history_mutation();

CREATE TABLE priyopet_workspace.visits (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), appointment_id uuid NOT NULL UNIQUE REFERENCES priyopet_workspace.clinic_appointments(id),
 doctor_id uuid NOT NULL REFERENCES priyopet_identity.accounts(id), symptoms text NOT NULL DEFAULT '', diagnosis text NOT NULL DEFAULT '',
 notes text NOT NULL DEFAULT '', revision integer NOT NULL DEFAULT 0 CHECK (revision >= 0), finalized_at timestamptz, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE priyopet_workspace.visit_notes (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, visit_id uuid NOT NULL REFERENCES priyopet_workspace.visits(id),
 author_id uuid NOT NULL REFERENCES priyopet_identity.accounts(id), body text NOT NULL CHECK (length(body) BETWEEN 1 AND 8000),
 occurred_at timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER workspace_visit_note_immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON priyopet_workspace.visit_notes
 FOR EACH STATEMENT EXECUTE FUNCTION priyopet_workspace.reject_history_mutation();

CREATE TABLE priyopet_workspace.preventive_records (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), visit_id uuid NOT NULL REFERENCES priyopet_workspace.visits(id),
 category text NOT NULL CHECK (category IN ('vaccination','deworming','follow_up')), label text NOT NULL, lot_reference text,
 administered_on date, due_on date, note text NOT NULL DEFAULT '', created_at timestamptz NOT NULL DEFAULT now(),
 recorded_by uuid NOT NULL REFERENCES priyopet_identity.accounts(id),
 CHECK (administered_on IS NOT NULL OR due_on IS NOT NULL), CHECK (due_on IS NULL OR administered_on IS NULL OR due_on >= administered_on)
);
CREATE INDEX workspace_preventive_due ON priyopet_workspace.preventive_records(due_on) WHERE due_on IS NOT NULL;
CREATE TABLE priyopet_workspace.private_files (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), pet_id uuid REFERENCES priyopet_workspace.pets(id),
 visit_id uuid REFERENCES priyopet_workspace.visits(id),
 kind text NOT NULL CHECK (kind IN ('pet_photo','laboratory','xray','medical_pdf','consent')),
 media_type text NOT NULL, bytes integer NOT NULL CHECK (bytes > 0),
 payload bytea NOT NULL CHECK (octet_length(payload) = bytes),
 caption text NOT NULL DEFAULT '', captured_on date, removed_at timestamptz,
 uploaded_by uuid NOT NULL REFERENCES priyopet_identity.accounts(id), uploaded_at timestamptz NOT NULL DEFAULT now(),
 CHECK ((kind = 'pet_photo' AND pet_id IS NOT NULL AND visit_id IS NULL AND bytes <= 5242880 AND media_type IN ('image/jpeg','image/png'))
   OR (kind <> 'pet_photo' AND visit_id IS NOT NULL AND pet_id IS NULL))
);
CREATE INDEX workspace_pet_photos_scope ON priyopet_workspace.private_files(pet_id, uploaded_at) WHERE removed_at IS NULL;
CREATE INDEX workspace_visit_files_scope ON priyopet_workspace.private_files(visit_id, uploaded_at) WHERE removed_at IS NULL;
CREATE TABLE priyopet_workspace.file_grants (
 digest text PRIMARY KEY, file_id uuid NOT NULL REFERENCES priyopet_workspace.private_files(id),
 staff_id uuid NOT NULL REFERENCES priyopet_identity.accounts(id), expires_at timestamptz NOT NULL
);
CREATE INDEX workspace_file_grant_expiry ON priyopet_workspace.file_grants(expires_at);

CREATE TABLE priyopet_workspace.prescriptions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), visit_id uuid NOT NULL REFERENCES priyopet_workspace.visits(id),
 version integer NOT NULL CHECK (version > 0), author_id uuid NOT NULL REFERENCES priyopet_identity.accounts(id),
 UNIQUE(visit_id,version), issued_at timestamptz, directions text NOT NULL DEFAULT '', created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE priyopet_workspace.prescription_items (
 prescription_id uuid NOT NULL REFERENCES priyopet_workspace.prescriptions(id), position integer NOT NULL,
 medicine text NOT NULL, strength text NOT NULL, dose text NOT NULL, frequency text NOT NULL, duration text NOT NULL, instructions text NOT NULL,
 PRIMARY KEY(prescription_id,position), CHECK(position > 0)
);
