CREATE TABLE priyopet_workspace.product_blobs (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), owner_id uuid NOT NULL REFERENCES priyopet_identity.accounts(id),
 proof_digest text NOT NULL UNIQUE, media_type text NOT NULL CHECK(media_type IN ('image/png','image/jpeg','image/webp')),
 bytes integer NOT NULL CHECK(bytes BETWEEN 1 AND 4194304), payload bytea NOT NULL CHECK(octet_length(payload)=bytes),
 created_at timestamptz NOT NULL DEFAULT now()
);
