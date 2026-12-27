-- A guardian-reported concern at registration is separate from a clinician's
-- signed, categorized medical alert. Preserve the original intake evidence.
ALTER TABLE priyopet_workspace.pets
 ADD COLUMN intake_warning text CHECK (char_length(btrim(intake_warning)) BETWEEN 1 AND 1000);

CREATE FUNCTION priyopet_workspace.preserve_intake_warning() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.intake_warning IS DISTINCT FROM OLD.intake_warning THEN
   RAISE EXCEPTION 'The original intake warning is retained' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END;
$$;
CREATE TRIGGER preserve_intake_warning BEFORE UPDATE OF intake_warning ON priyopet_workspace.pets
 FOR EACH ROW EXECUTE FUNCTION priyopet_workspace.preserve_intake_warning();
