-- Publication is opt-in. Fees and display names stay in the existing catalogues.
ALTER TABLE priyopet_workspace.doctor_profiles
 ADD COLUMN public_bio text CHECK (length(public_bio)<=600),
 ADD COLUMN published boolean NOT NULL DEFAULT false,
 ADD COLUMN publication_revision integer NOT NULL DEFAULT 0;
CREATE TABLE priyopet_workspace.web_services (
 doctor_id uuid NOT NULL REFERENCES priyopet_workspace.doctor_profiles(account_id),
 service_id uuid NOT NULL REFERENCES priyopet_workspace.service_catalogue(id),
 minutes integer NOT NULL CHECK (minutes BETWEEN 1 AND 1440),
 PRIMARY KEY (doctor_id,service_id)
);
ALTER TABLE priyopet_workspace.doctor_schedules ADD COLUMN blocks tstzmultirange NOT NULL DEFAULT '{}';
-- Replace the predicates atomically so a request occupies the same doctor and pet
-- calendar as a staff booking, even under concurrent transactions.
ALTER TABLE priyopet_workspace.clinic_appointments
 DROP CONSTRAINT clinic_appointments_status_check,
 DROP CONSTRAINT clinic_appointments_doctor_id_tstzrange_excl,
 DROP CONSTRAINT clinic_appointments_pet_id_tstzrange_excl,
 ADD COLUMN web_service_id uuid REFERENCES priyopet_workspace.service_catalogue(id),
 ADD COLUMN web_fee_minor bigint CHECK (web_fee_minor>=0),
 ADD COLUMN web_request uuid,
 ADD COLUMN confirmed_at timestamptz,
 ADD CONSTRAINT clinic_request_shape CHECK (
   num_nonnulls(web_request,web_service_id,web_fee_minor) IN (0,3) AND
   (status<>'requested' OR (web_request IS NOT NULL AND confirmed_at IS NULL))),
 ADD UNIQUE(created_by,web_request),
 ADD CHECK(status IN ('requested','scheduled','checked_in','in_consultation','completed','cancelled','no_show')),
 ADD EXCLUDE USING gist(doctor_id WITH =,tstzrange(starts_at,ends_at,'[)') WITH &&) WHERE(status NOT IN ('cancelled','no_show')),
 ADD EXCLUDE USING gist(pet_id WITH =,tstzrange(starts_at,ends_at,'[)') WITH &&) WHERE(status NOT IN ('cancelled','no_show'));
CREATE INDEX clinic_customer_requests ON priyopet_workspace.clinic_appointments(created_by,starts_at) WHERE web_request IS NOT NULL;
ALTER TABLE priyopet_workspace.medicines ADD COLUMN online_policy text NOT NULL DEFAULT 'hidden'
 CHECK(online_policy IN ('hidden','prescription','approved'));
