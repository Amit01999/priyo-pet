CREATE TABLE priyopet_workspace.channel_suppressions (
 channel text NOT NULL CHECK(channel IN ('whatsapp','email','sms')), destination_digest text NOT NULL,
 reason text NOT NULL CHECK(reason IN ('opt_out','operator_hold')), created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(channel,destination_digest)
);
ALTER TABLE priyopet_workspace.message_jobs ADD COLUMN fallback_root uuid REFERENCES priyopet_workspace.message_jobs(id);
ALTER TABLE priyopet_workspace.message_jobs ADD COLUMN fallback_rank integer NOT NULL DEFAULT 0 CHECK(fallback_rank BETWEEN 0 AND 2);
