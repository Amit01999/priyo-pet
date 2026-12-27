CREATE TABLE priyopet_workspace.private_upload_intents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  staff_id uuid NOT NULL REFERENCES priyopet_identity.accounts(id),
  pet_id uuid REFERENCES priyopet_workspace.pets(id),
  visit_id uuid REFERENCES priyopet_workspace.visits(id),
  kind text NOT NULL CHECK (kind IN ('pet_photo','laboratory','xray','medical_pdf','consent')),
  media_type text NOT NULL CHECK (media_type IN ('image/png','image/jpeg','application/pdf')),
  bytes integer NOT NULL CHECK (bytes BETWEEN 1 AND 16777216),
  checksum text NOT NULL CHECK (checksum ~ '^[a-f0-9]{64}$'),
  caption text NOT NULL DEFAULT '',
  captured_on date,
  expires_at timestamptz NOT NULL DEFAULT now()+interval '10 minutes',
  completed_at timestamptz,
  CHECK ((pet_id IS NOT NULL) <> (visit_id IS NOT NULL))
);
CREATE INDEX workspace_upload_intent_expiry ON priyopet_workspace.private_upload_intents(expires_at);
