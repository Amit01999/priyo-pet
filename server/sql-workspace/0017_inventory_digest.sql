CREATE TABLE priyopet_workspace.inventory_digest_preferences (
 manager_id uuid PRIMARY KEY REFERENCES priyopet_identity.accounts(id),
 subscribed boolean NOT NULL, updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE priyopet_workspace.inventory_digest_jobs (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), manager_id uuid NOT NULL REFERENCES priyopet_identity.accounts(id),
 business_day date NOT NULL, due_at timestamptz NOT NULL, claim_until timestamptz,
 status text NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','working','submitted','blocked','failed','uncertain')),
 finished_at timestamptz, UNIQUE(manager_id,business_day)
);
CREATE INDEX workspace_inventory_digest_ready ON priyopet_workspace.inventory_digest_jobs(due_at,id) WHERE status='queued';
