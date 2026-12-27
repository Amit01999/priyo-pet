CREATE TABLE priyopet_workspace.automation_runs (
 task text NOT NULL CHECK(task IN ('preventive_reminders','inventory_digest')),
 business_day date NOT NULL, processed integer NOT NULL DEFAULT 0 CHECK(processed>=0),
 completed_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(task,business_day)
);
CREATE TABLE priyopet_workspace.automation_health (
 task text PRIMARY KEY, last_attempt_at timestamptz NOT NULL DEFAULT now(),
 last_success_at timestamptz, consecutive_failures integer NOT NULL DEFAULT 0 CHECK(consecutive_failures>=0),
 processed integer NOT NULL DEFAULT 0 CHECK(processed>=0)
);
