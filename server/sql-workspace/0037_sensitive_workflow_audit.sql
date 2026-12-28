-- Keep the operational fields needed to explain a transition. Contact, clinical,
-- free-text, proof and credential fields are retained only in their source records.
DO $$
DECLARE definition text[];
BEGIN
 FOREACH definition SLICE 1 IN ARRAY ARRAY[
  ['priyopet_workspace','clients','id','id,linked_customer,locale,revision,archived_at,merged_into'],
  ['priyopet_workspace','pets','id','id,client_id,revision,archived_at'],
  ['priyopet_workspace','client_link_reviews','id','id,client_id,customer_id,status,decided_by,decided_at'],
  ['priyopet_workspace','client_merge_reviews','id','id,source_id,target_id,source_revision,target_revision,decision,decided_at'],
  ['priyopet_workspace','doctor_schedules','id','id,doctor_id,starts_at,ends_at,disabled_at'],
  ['priyopet_workspace','clinic_appointments','id','id,doctor_id,schedule_id,starts_at,ends_at,status,revision'],
  ['priyopet_workspace','preventive_records','id','id,visit_id,regimen_id,category,administered_on,due_on'],
  ['priyopet_workspace','visit_consents','id','id,visit_id,template_id,prepared_by'],
  ['priyopet_workspace','product_returns','id','id,line_id,lot_id,units,intake_by'],
  ['priyopet_workspace','product_return_decisions','return_id','return_id,decision,decided_at'],
  ['priyopet_workspace','web_return_decisions','request_id','request_id,outcome,amount_minor,recorded_at'],
  ['priyopet_workspace','web_return_postings','request_id','request_id,posted_at'],
  ['priyopet_workspace','role_restrictions','role','role,area'],
  ['priyopet_workspace','workspace_settings','key','key,revision']
 ] LOOP
  EXECUTE format('CREATE OR REPLACE TRIGGER workspace_business_mutation AFTER INSERT OR UPDATE OR DELETE ON %I.%I
    FOR EACH ROW EXECUTE FUNCTION priyopet_workspace.audit_business_mutation(%L,%L)',
    definition[1],definition[2],definition[3],definition[4]);
 END LOOP;
END $$;
