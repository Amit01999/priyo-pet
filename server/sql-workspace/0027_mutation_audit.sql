ALTER TABLE priyopet_workspace.audit ALTER COLUMN actor DROP NOT NULL;
ALTER TABLE priyopet_workspace.audit ADD COLUMN source text NOT NULL DEFAULT 'recorded'
 CHECK(source IN ('recorded','staff','customer','public','automation'));
ALTER TABLE priyopet_workspace.audit ADD CONSTRAINT workspace_audit_source_actor
 CHECK((source IN ('public','automation'))=(actor IS NULL));

CREATE FUNCTION priyopet_workspace.audit_business_mutation() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE
 source_kind text:=nullif(current_setting('priyopet.audit_source',true),'');
 principal uuid:=nullif(current_setting('priyopet.audit_actor',true),'')::uuid;
 previous jsonb;
 updated jsonb;
 pointer text;
 record_id uuid;
 fields text[]:=string_to_array(TG_ARGV[1],',');
BEGIN
 IF source_kind IS NULL THEN RETURN NULL; END IF;
 IF TG_OP<>'INSERT' THEN
   SELECT jsonb_object_agg(key,value) INTO previous FROM jsonb_each(to_jsonb(OLD)) WHERE key=ANY(fields);
 END IF;
 IF TG_OP<>'DELETE' THEN
   SELECT jsonb_object_agg(key,value) INTO updated FROM jsonb_each(to_jsonb(NEW)) WHERE key=ANY(fields);
 END IF;
 IF TG_OP='UPDATE' AND previous IS NOT DISTINCT FROM updated THEN RETURN NULL; END IF;
 pointer:=coalesce(updated->>TG_ARGV[0],previous->>TG_ARGV[0]);
 IF pointer ~ '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$' THEN record_id:=pointer::uuid; END IF;
 INSERT INTO priyopet_workspace.audit(actor,source,action,resource_kind,resource_id,before_state,after_state)
 VALUES(principal,source_kind,'database.'||lower(TG_OP),TG_TABLE_SCHEMA||'.'||TG_TABLE_NAME,record_id,previous,updated);
 RETURN NULL;
END $$;

DO $$
DECLARE definition text[];
BEGIN
 FOREACH definition SLICE 1 IN ARRAY ARRAY[
  ['priyopet_commerce','products','id','id,enabled,archived_at,inventory_revision,revision,has_variants'],
  ['priyopet_commerce','categories','id','id,enabled,archived_at,revision'],
  ['priyopet_commerce','skus','id','id,product_id,enabled,retired,selling_minor,regular_minor'],
  ['priyopet_commerce','stock_balances','sku_id','sku_id,on_hand'],
  ['priyopet_commerce','shop_settings','id','id,delivery_minor,revision'],
  ['priyopet_commerce','product_images','id','id,product_id,position'],
  ['priyopet_sales','orders','id','id,status,total_minor,active,restoration'],
  ['priyopet_sales','checkout_attempts','id','id,state,order_id'],
  ['priyopet_sales','shop_payment_claims','order_id','order_id,status,amount_minor,active_claim'],
  ['priyopet_sales','shop_payment_decisions','id','id,outcome,order_id,decision_at'],
  ['priyopet_sales','inventory_movements','id','id,sku_id,kind,delta,before_qty,after_qty'],
  ['priyopet_campaign','appointments','id','id,status,active,revision,campaign_id,slot_number'],
  ['priyopet_campaign','campaigns','id','id,active,archived,revision'],
  ['priyopet_campaign','campaign_slot_claims','day_id','day_id,campaign_id,slot_number,appointment_id'],
  ['priyopet_campaign','campaign_payment_claims','appointment_id','appointment_id,status,amount_minor'],
  ['priyopet_campaign','campaign_payment_decisions','id','id,appointment_id,outcome,decision_at'],
  ['priyopet_files','assets','id','id,state,asset_kind'],
  ['priyopet_workspace','invoices','id','id,status,subtotal_minor,discount_minor,total_minor,revision,issued_at'],
  ['priyopet_workspace','receipts','id','id,invoice_id,amount_minor,tender'],
  ['priyopet_workspace','cash_sessions','id','id,opening_minor,expected_minor,counted_minor,closed_at'],
  ['priyopet_workspace','data_requests','id','id,kind,status,reviewed_at'],
  ['priyopet_workspace','private_files','id','id,kind,bytes,removed_at'],
  ['priyopet_workspace','visits','id','id,revision,finalized_at'],
  ['priyopet_workspace','prescriptions','id','id,version,issued_at,predecessor_id'],
  ['priyopet_workspace','stock_lots','id','id,medicine_id,on_hand,state,expires_on'],
  ['priyopet_workspace','suppliers','id','id,revision,archived_at']
 ] LOOP
  EXECUTE format('CREATE TRIGGER workspace_business_mutation AFTER INSERT OR UPDATE OR DELETE ON %I.%I
    FOR EACH ROW EXECUTE FUNCTION priyopet_workspace.audit_business_mutation(%L,%L)',
    definition[1],definition[2],definition[3],definition[4]);
 END LOOP;
END $$;
