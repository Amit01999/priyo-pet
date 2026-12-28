ALTER TABLE priyopet_workspace.invoices
  ADD COLUMN clinic_profile jsonb CHECK (clinic_profile IS NULL OR jsonb_typeof(clinic_profile)='object');
