CREATE TABLE priyopet_workspace.provider_delivery_events (
 channel text NOT NULL CHECK(channel IN ('whatsapp','email','sms')),
 provider_reference text NOT NULL CHECK(length(provider_reference) BETWEEN 1 AND 200),
 status text NOT NULL CHECK(status IN ('sent','delivered','read','failed')),
 recorded_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(channel,provider_reference,status)
);
CREATE TRIGGER workspace_provider_history_immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON priyopet_workspace.provider_delivery_events
 FOR EACH STATEMENT EXECUTE FUNCTION priyopet_workspace.reject_history_mutation();
CREATE INDEX workspace_provider_attempt_reference ON priyopet_workspace.message_attempts(provider_reference,job_id)
 WHERE outcome='sent' AND provider_reference IS NOT NULL;
