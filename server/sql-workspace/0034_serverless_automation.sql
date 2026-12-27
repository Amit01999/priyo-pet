CREATE TABLE priyopet_workspace.automation_leases (
  task text PRIMARY KEY,
  claim uuid NOT NULL,
  expires_at timestamptz NOT NULL
);
