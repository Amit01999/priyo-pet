CREATE TABLE priyopet_workspace.clients (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text NOT NULL CHECK (length(btrim(name)) BETWEEN 2 AND 160),
 phone text NOT NULL CHECK (phone ~ '^[+]8801[3-9][0-9]{8}$'), email text, address text NOT NULL DEFAULT '',
 linked_customer uuid UNIQUE REFERENCES priyopet_identity.accounts(id),
 locale text NOT NULL DEFAULT 'bn-BD' CHECK (locale IN ('bn-BD','en-BD')),
 revision integer NOT NULL DEFAULT 0 CHECK (revision >= 0), archived_at timestamptz,
 created_by uuid NOT NULL REFERENCES priyopet_identity.accounts(id), created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX workspace_client_phone ON priyopet_workspace.clients(phone) WHERE archived_at IS NULL;
CREATE INDEX workspace_client_name ON priyopet_workspace.clients USING gin(name gin_trgm_ops) WHERE archived_at IS NULL;

CREATE TABLE priyopet_workspace.pets (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), client_id uuid NOT NULL REFERENCES priyopet_workspace.clients(id),
 name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 120), species text NOT NULL,
 breed text, sex text NOT NULL CHECK (sex IN ('male','female','unknown')), birth_date date, notes text NOT NULL DEFAULT '',
 revision integer NOT NULL DEFAULT 0 CHECK (revision >= 0), archived_at timestamptz,
 created_by uuid NOT NULL REFERENCES priyopet_identity.accounts(id), created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX workspace_pet_owner ON priyopet_workspace.pets(client_id) WHERE archived_at IS NULL;
CREATE INDEX workspace_pet_name ON priyopet_workspace.pets USING gin(name gin_trgm_ops) WHERE archived_at IS NULL;

CREATE TABLE priyopet_workspace.measurements (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), pet_id uuid NOT NULL REFERENCES priyopet_workspace.pets(id),
 weight_kg numeric(7,3) NOT NULL CHECK (weight_kg > 0), measured_at timestamptz NOT NULL DEFAULT now(),
 recorded_by uuid NOT NULL REFERENCES priyopet_identity.accounts(id)
);

CREATE TABLE priyopet_workspace.client_link_reviews (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), client_id uuid NOT NULL REFERENCES priyopet_workspace.clients(id),
 customer_id uuid NOT NULL REFERENCES priyopet_identity.accounts(id), requested_by uuid NOT NULL REFERENCES priyopet_identity.accounts(id),
 status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted','declined')), decided_by uuid REFERENCES priyopet_identity.accounts(id),
 created_at timestamptz NOT NULL DEFAULT now(), decided_at timestamptz,
 CHECK ((status = 'pending' AND decided_by IS NULL AND decided_at IS NULL) OR (status <> 'pending' AND decided_by IS NOT NULL AND decided_by <> requested_by AND decided_at IS NOT NULL))
);
CREATE UNIQUE INDEX workspace_one_open_client_link ON priyopet_workspace.client_link_reviews(client_id,customer_id) WHERE status = 'pending';

CREATE TABLE priyopet_workspace.audit (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, actor uuid NOT NULL REFERENCES priyopet_identity.accounts(id),
 action text NOT NULL CHECK (length(action) BETWEEN 1 AND 80), resource_kind text NOT NULL,
 resource_id uuid, occurred_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX workspace_audit_current ON priyopet_workspace.audit(occurred_at DESC, id DESC);
CREATE FUNCTION priyopet_workspace.reject_history_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Historical evidence is append-only' USING ERRCODE = '55000';
END
$$;
CREATE TRIGGER workspace_audit_immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON priyopet_workspace.audit
 FOR EACH STATEMENT EXECUTE FUNCTION priyopet_workspace.reject_history_mutation();
