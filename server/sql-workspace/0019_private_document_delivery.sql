CREATE TABLE priyopet_workspace.document_delivery_payloads (
 job_id uuid PRIMARY KEY REFERENCES priyopet_workspace.message_jobs(id),
 document_kind text NOT NULL CHECK(document_kind IN('prescription','invoice')),
 document_id uuid NOT NULL, filename text NOT NULL CHECK(filename IN('prescription.pdf','invoice.pdf')),
 destination_digest text NOT NULL CHECK(destination_digest ~ '^[a-f0-9]{64}$'),
 payload bytea NOT NULL, expires_at timestamptz NOT NULL
);
CREATE INDEX workspace_document_delivery_expiry ON priyopet_workspace.document_delivery_payloads(expires_at);
