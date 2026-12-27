CREATE TABLE priyopet_workspace.inbound_messages (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), provider_id text NOT NULL UNIQUE,
 client_id uuid NOT NULL REFERENCES priyopet_workspace.clients(id),
 destination_digest text NOT NULL CHECK(destination_digest ~ '^[a-f0-9]{64}$'),
 body text NOT NULL CHECK(length(body) BETWEEN 1 AND 2000),
 received_at timestamptz NOT NULL, expires_at timestamptz NOT NULL CHECK(expires_at>received_at)
);
CREATE INDEX workspace_inbound_expiry ON priyopet_workspace.inbound_messages(expires_at);
CREATE INDEX workspace_inbound_recent ON priyopet_workspace.inbound_messages(received_at DESC,id);
