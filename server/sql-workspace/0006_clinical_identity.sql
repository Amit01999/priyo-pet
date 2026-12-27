CREATE TABLE priyopet_workspace.pet_alerts (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), pet_id uuid NOT NULL REFERENCES priyopet_workspace.pets(id),
 body text NOT NULL CHECK(length(btrim(body)) BETWEEN 1 AND 1500),
 severity text NOT NULL CHECK(severity IN ('warning','critical')), created_by uuid NOT NULL REFERENCES priyopet_identity.accounts(id),
 created_at timestamptz NOT NULL DEFAULT now(), resolved_at timestamptz, resolved_by uuid REFERENCES priyopet_identity.accounts(id),
 CHECK((resolved_at IS NULL)=(resolved_by IS NULL))
);
CREATE INDEX workspace_open_pet_alerts ON priyopet_workspace.pet_alerts(pet_id,created_at DESC) WHERE resolved_at IS NULL;
