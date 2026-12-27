CREATE TABLE priyopet_workspace.customer_preferences (
  account_id uuid PRIMARY KEY REFERENCES priyopet_identity.accounts(id),
  locale text NOT NULL CHECK (locale IN ('bn-BD', 'en-BD')),
  changed_at timestamptz NOT NULL DEFAULT now()
);
