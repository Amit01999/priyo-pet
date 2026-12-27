CREATE SCHEMA "priyopet_campaign";
--> statement-breakpoint
CREATE SCHEMA "priyopet_files";
--> statement-breakpoint
CREATE TABLE "priyopet_files"."asset_reconciliation" (
	"source_id" text PRIMARY KEY NOT NULL,
	"asset_id" uuid,
	"reason" text NOT NULL,
	"evidence" jsonb NOT NULL,
	"recorded_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "priyopet_files"."assets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"provider" text NOT NULL,
	"provider_key" text NOT NULL,
	"visibility" text NOT NULL,
	"purpose" text NOT NULL,
	"state" text DEFAULT 'Review' NOT NULL,
	"ownership" text NOT NULL,
	"uploaded_by" uuid,
	"owner_realm" text DEFAULT 'staff' NOT NULL,
	"legacy_operator" text,
	"content_type" text,
	"size_bytes" bigint,
	"object_version" text,
	"content_hash" text,
	"created_at" timestamp with time zone,
	"updated_at" timestamp with time zone,
	CONSTRAINT "files_provider_asset_uq" UNIQUE("provider","provider_key"),
	CONSTRAINT "files_asset_classification_ck" CHECK ("priyopet_files"."assets"."owner_realm" = 'staff' AND "priyopet_files"."assets"."size_bytes" >= 0 AND
      (("priyopet_files"."assets"."visibility" = 'public') = ("priyopet_files"."assets"."purpose" = 'product')) AND "priyopet_files"."assets"."visibility" IN ('public','private')
      AND "priyopet_files"."assets"."purpose" IN ('product','pet-photo','lab','xray','medical-pdf','consent','prescription','invoice')
      AND "priyopet_files"."assets"."state" IN ('Available','Queued','Removing','Failed','Uncertain','Removed','Review')
      AND "priyopet_files"."assets"."ownership" IN ('attested','legacy-record','unverified') AND ("priyopet_files"."assets"."ownership" <> 'unverified' OR "priyopet_files"."assets"."state" = 'Review'))
);
--> statement-breakpoint
CREATE TABLE "priyopet_campaign"."appointments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"public_id" text NOT NULL,
	"legacy_id" text,
	"campaign_id" uuid NOT NULL,
	"day_id" uuid NOT NULL,
	"slot_number" integer NOT NULL,
	"local_time" text NOT NULL,
	"guardian_name" text NOT NULL,
	"guardian_phone" text NOT NULL,
	"pet_name" text NOT NULL,
	"applicant_snapshot" jsonb NOT NULL,
	"consent_acknowledged" boolean,
	"consent_version" integer,
	"notes" text DEFAULT '' NOT NULL,
	"source" text NOT NULL,
	"booked_by" uuid,
	"status" text DEFAULT 'Pending' NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"archived" boolean DEFAULT false NOT NULL,
	"ticket_reference" text NOT NULL,
	"appointment_number" text,
	"revision" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone,
	"updated_at" timestamp with time zone,
	CONSTRAINT "appointments_public_id_unique" UNIQUE("public_id"),
	CONSTRAINT "appointments_legacy_id_unique" UNIQUE("legacy_id"),
	CONSTRAINT "campaign_appointment_slot_identity_uq" UNIQUE("id","campaign_id","day_id","slot_number"),
	CONSTRAINT "campaign_appointment_scope_uq" UNIQUE("campaign_id","id"),
	CONSTRAINT "campaign_ticket_ref_uq" UNIQUE("campaign_id","ticket_reference"),
	CONSTRAINT "campaign_appointment_shape_ck" CHECK ("priyopet_campaign"."appointments"."public_id" ~ '^[a-f0-9]{24}$' AND ("priyopet_campaign"."appointments"."legacy_id" IS NULL OR "priyopet_campaign"."appointments"."legacy_id" = "priyopet_campaign"."appointments"."public_id")
      AND "priyopet_campaign"."appointments"."local_time" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' AND "priyopet_campaign"."appointments"."slot_number" >= 1 AND "priyopet_campaign"."appointments"."revision" >= 0 AND length("priyopet_campaign"."appointments"."ticket_reference") > 0
      AND "priyopet_campaign"."appointments"."source" IN ('public','admin-walkin') AND "priyopet_campaign"."appointments"."status" IN ('Pending','Confirmed','Completed','Cancelled')
      AND "priyopet_campaign"."appointments"."active" = (NOT "priyopet_campaign"."appointments"."archived" AND "priyopet_campaign"."appointments"."status" <> 'Cancelled'))
);
--> statement-breakpoint
CREATE TABLE "priyopet_campaign"."campaigns" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"public_id" text NOT NULL,
	"legacy_id" text,
	"slug" text NOT NULL,
	"title" text NOT NULL,
	"sponsor" text NOT NULL,
	"organizer" text NOT NULL,
	"venue" text NOT NULL,
	"venue_map_query" text NOT NULL,
	"start_minute" integer NOT NULL,
	"slot_duration_minutes" integer NOT NULL,
	"max_slots_per_day" integer NOT NULL,
	"registration_opens_at" timestamp with time zone NOT NULL,
	"registration_closes_at" timestamp with time zone NOT NULL,
	"fee_minor" bigint NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"duration_locked" boolean DEFAULT false NOT NULL,
	"revision" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone,
	"updated_at" timestamp with time zone,
	CONSTRAINT "campaigns_public_id_unique" UNIQUE("public_id"),
	CONSTRAINT "campaigns_legacy_id_unique" UNIQUE("legacy_id"),
	CONSTRAINT "campaigns_slug_unique" UNIQUE("slug"),
	CONSTRAINT "campaign_config_ck" CHECK ("priyopet_campaign"."campaigns"."slug" ~ '^[a-z0-9][a-z0-9-]{0,159}$' AND "priyopet_campaign"."campaigns"."public_id" ~ '^[a-f0-9]{24}$'
    AND ("priyopet_campaign"."campaigns"."legacy_id" IS NULL OR "priyopet_campaign"."campaigns"."legacy_id" = "priyopet_campaign"."campaigns"."public_id") AND "priyopet_campaign"."campaigns"."registration_opens_at" < "priyopet_campaign"."campaigns"."registration_closes_at"
    AND "priyopet_campaign"."campaigns"."start_minute" BETWEEN 0 AND 1439 AND "priyopet_campaign"."campaigns"."slot_duration_minutes" BETWEEN 1 AND 1440 AND "priyopet_campaign"."campaigns"."max_slots_per_day" BETWEEN 1 AND 1440
    AND "priyopet_campaign"."campaigns"."start_minute" + "priyopet_campaign"."campaigns"."slot_duration_minutes" * "priyopet_campaign"."campaigns"."max_slots_per_day" <= 1440 AND "priyopet_campaign"."campaigns"."revision" >= 0 AND "priyopet_campaign"."campaigns"."fee_minor" BETWEEN 0 AND 7036874417766399)
);
--> statement-breakpoint
CREATE TABLE "priyopet_campaign"."campaign_payment_claims" (
	"appointment_id" uuid PRIMARY KEY NOT NULL,
	"campaign_id" uuid NOT NULL,
	"reference" text,
	"normalized_reference" text,
	"amount_minor" bigint,
	"status" text,
	"active_claim" boolean NOT NULL,
	"customer_attested" boolean,
	"created_at" timestamp with time zone,
	CONSTRAINT "campaign_claim_shape_ck" CHECK (("priyopet_campaign"."campaign_payment_claims"."reference" IS NULL) = ("priyopet_campaign"."campaign_payment_claims"."normalized_reference" IS NULL) AND "priyopet_campaign"."campaign_payment_claims"."amount_minor" BETWEEN 0 AND 7036874417766399
      AND "priyopet_campaign"."campaign_payment_claims"."status" IN ('Pending Verification','Verified','Rejected'))
);
--> statement-breakpoint
CREATE TABLE "priyopet_files"."asset_cleanup" (
	"asset_id" uuid PRIMARY KEY NOT NULL,
	"state" text NOT NULL,
	"attempt" integer DEFAULT 0 NOT NULL,
	"initiated_by" uuid,
	"issue" text,
	"requested_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	CONSTRAINT "files_cleanup_state_ck" CHECK ("priyopet_files"."asset_cleanup"."attempt" >= 0 AND "priyopet_files"."asset_cleanup"."state" IN ('Queued','Removing','Failed','Uncertain','Removed'))
);
--> statement-breakpoint
CREATE TABLE "priyopet_campaign"."campaign_days" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"campaign_id" uuid NOT NULL,
	"local_date" date NOT NULL,
	"configured" boolean DEFAULT true NOT NULL,
	"closed" boolean DEFAULT false NOT NULL,
	"capacity_override" integer,
	CONSTRAINT "campaign_day_date_uq" UNIQUE("campaign_id","local_date"),
	CONSTRAINT "campaign_day_scope_uq" UNIQUE("campaign_id","id"),
	CONSTRAINT "campaign_day_capacity_ck" CHECK ("priyopet_campaign"."campaign_days"."capacity_override" BETWEEN 1 AND 1440)
);
--> statement-breakpoint
CREATE TABLE "priyopet_campaign"."campaign_payment_decisions" (
	"appointment_id" uuid PRIMARY KEY NOT NULL,
	"outcome" text NOT NULL,
	"staff_id" uuid,
	"staff_realm" text DEFAULT 'staff' NOT NULL,
	"staff_public_id" text,
	"decided_at" timestamp with time zone,
	"reason" text,
	"imported" boolean DEFAULT false NOT NULL,
	CONSTRAINT "campaign_decision_ck" CHECK ("priyopet_campaign"."campaign_payment_decisions"."staff_realm" = 'staff' AND "priyopet_campaign"."campaign_payment_decisions"."outcome" IN ('Verified','Rejected') AND ("priyopet_campaign"."campaign_payment_decisions"."imported" OR ("priyopet_campaign"."campaign_payment_decisions"."staff_id" IS NOT NULL AND "priyopet_campaign"."campaign_payment_decisions"."decided_at" IS NOT NULL)))
);
--> statement-breakpoint
CREATE TABLE "priyopet_campaign"."campaign_reconciliation" (
	"source_id" text PRIMARY KEY NOT NULL,
	"campaign_id" uuid,
	"reason" text NOT NULL,
	"evidence" jsonb NOT NULL,
	"recorded_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "priyopet_campaign"."appointment_history" (
	"appointment_id" uuid NOT NULL,
	"sequence" integer NOT NULL,
	"action" text NOT NULL,
	"status" text NOT NULL,
	"actor" uuid,
	"occurred_at" timestamp with time zone,
	CONSTRAINT "appointment_history_appointment_id_sequence_pk" PRIMARY KEY("appointment_id","sequence")
);
--> statement-breakpoint
CREATE TABLE "priyopet_campaign"."campaign_notification_intents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"appointment_id" uuid NOT NULL,
	"event" text NOT NULL,
	"revision" integer NOT NULL,
	"state" text DEFAULT 'Pending' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "campaign_intent_event_uq" UNIQUE("appointment_id","event","revision")
);
--> statement-breakpoint
CREATE TABLE "priyopet_campaign"."appointment_requests" (
	"campaign_id" uuid NOT NULL,
	"operation_scope" text NOT NULL,
	"key_hash" text NOT NULL,
	"fingerprint" text NOT NULL,
	"appointment_id" uuid NOT NULL,
	"receipt" jsonb NOT NULL,
	CONSTRAINT "appointment_requests_campaign_id_operation_scope_key_hash_pk" PRIMARY KEY("campaign_id","operation_scope","key_hash"),
	CONSTRAINT "appointment_requests_appointment_id_unique" UNIQUE("appointment_id")
);
--> statement-breakpoint
CREATE TABLE "priyopet_campaign"."campaign_slot_claims" (
	"campaign_id" uuid NOT NULL,
	"day_id" uuid NOT NULL,
	"slot_number" integer NOT NULL,
	"appointment_id" uuid,
	"block_reason" text,
	"block_actor" uuid,
	"legacy_block_id" text,
	"created_at" timestamp with time zone,
	CONSTRAINT "campaign_slot_claims_day_id_slot_number_pk" PRIMARY KEY("day_id","slot_number"),
	CONSTRAINT "campaign_slot_claims_appointment_id_unique" UNIQUE("appointment_id"),
	CONSTRAINT "campaign_slot_claims_legacy_block_id_unique" UNIQUE("legacy_block_id"),
	CONSTRAINT "campaign_slot_kind_ck" CHECK ("priyopet_campaign"."campaign_slot_claims"."slot_number" >= 1 AND ("priyopet_campaign"."campaign_slot_claims"."appointment_id" IS NULL) = ("priyopet_campaign"."campaign_slot_claims"."block_reason" IS NOT NULL)
      AND ("priyopet_campaign"."campaign_slot_claims"."appointment_id" IS NULL OR ("priyopet_campaign"."campaign_slot_claims"."block_actor" IS NULL AND "priyopet_campaign"."campaign_slot_claims"."legacy_block_id" IS NULL)))
);
--> statement-breakpoint
CREATE TABLE "priyopet_files"."asset_delivery_urls" (
	"url" text PRIMARY KEY NOT NULL,
	"asset_id" uuid NOT NULL,
	"evidence" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "priyopet_files"."asset_reconciliation" ADD CONSTRAINT "asset_reconciliation_asset_id_assets_id_fk" FOREIGN KEY ("asset_id") REFERENCES "priyopet_files"."assets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "priyopet_files"."assets" ADD CONSTRAINT "files_staff_owner_fk" FOREIGN KEY ("uploaded_by","owner_realm") REFERENCES "priyopet_identity"."accounts"("id","realm") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "priyopet_campaign"."appointments" ADD CONSTRAINT "appointments_booked_by_accounts_id_fk" FOREIGN KEY ("booked_by") REFERENCES "priyopet_identity"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "priyopet_campaign"."appointments" ADD CONSTRAINT "campaign_appointment_day_fk" FOREIGN KEY ("campaign_id","day_id") REFERENCES "priyopet_campaign"."campaign_days"("campaign_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "priyopet_campaign"."campaign_payment_claims" ADD CONSTRAINT "campaign_claim_scope_fk" FOREIGN KEY ("campaign_id","appointment_id") REFERENCES "priyopet_campaign"."appointments"("campaign_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "priyopet_files"."asset_cleanup" ADD CONSTRAINT "asset_cleanup_asset_id_assets_id_fk" FOREIGN KEY ("asset_id") REFERENCES "priyopet_files"."assets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "priyopet_files"."asset_cleanup" ADD CONSTRAINT "asset_cleanup_initiated_by_accounts_id_fk" FOREIGN KEY ("initiated_by") REFERENCES "priyopet_identity"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "priyopet_campaign"."campaign_days" ADD CONSTRAINT "campaign_days_campaign_id_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "priyopet_campaign"."campaigns"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "priyopet_campaign"."campaign_payment_decisions" ADD CONSTRAINT "campaign_payment_decisions_appointment_id_campaign_payment_claims_appointment_id_fk" FOREIGN KEY ("appointment_id") REFERENCES "priyopet_campaign"."campaign_payment_claims"("appointment_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "priyopet_campaign"."campaign_payment_decisions" ADD CONSTRAINT "campaign_decision_staff_fk" FOREIGN KEY ("staff_id","staff_realm") REFERENCES "priyopet_identity"."accounts"("id","realm") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "priyopet_campaign"."campaign_reconciliation" ADD CONSTRAINT "campaign_reconciliation_campaign_id_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "priyopet_campaign"."campaigns"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "priyopet_campaign"."appointment_history" ADD CONSTRAINT "appointment_history_appointment_id_appointments_id_fk" FOREIGN KEY ("appointment_id") REFERENCES "priyopet_campaign"."appointments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "priyopet_campaign"."appointment_history" ADD CONSTRAINT "appointment_history_actor_accounts_id_fk" FOREIGN KEY ("actor") REFERENCES "priyopet_identity"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "priyopet_campaign"."campaign_notification_intents" ADD CONSTRAINT "campaign_notification_intents_appointment_id_appointments_id_fk" FOREIGN KEY ("appointment_id") REFERENCES "priyopet_campaign"."appointments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "priyopet_campaign"."appointment_requests" ADD CONSTRAINT "campaign_request_booking_fk" FOREIGN KEY ("campaign_id","appointment_id") REFERENCES "priyopet_campaign"."appointments"("campaign_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "priyopet_campaign"."campaign_slot_claims" ADD CONSTRAINT "campaign_slot_claims_block_actor_accounts_id_fk" FOREIGN KEY ("block_actor") REFERENCES "priyopet_identity"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "priyopet_campaign"."campaign_slot_claims" ADD CONSTRAINT "campaign_slot_day_fk" FOREIGN KEY ("campaign_id","day_id") REFERENCES "priyopet_campaign"."campaign_days"("campaign_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "priyopet_campaign"."campaign_slot_claims" ADD CONSTRAINT "campaign_slot_appointment_fk" FOREIGN KEY ("appointment_id","campaign_id","day_id","slot_number") REFERENCES "priyopet_campaign"."appointments"("id","campaign_id","day_id","slot_number") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "priyopet_files"."asset_delivery_urls" ADD CONSTRAINT "asset_delivery_urls_asset_id_assets_id_fk" FOREIGN KEY ("asset_id") REFERENCES "priyopet_files"."assets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "files_asset_owner_state_ix" ON "priyopet_files"."assets" USING btree ("uploaded_by","state");--> statement-breakpoint
CREATE UNIQUE INDEX "campaign_active_pet_ux" ON "priyopet_campaign"."appointments" USING btree ("campaign_id","guardian_phone",lower("pet_name")) WHERE "priyopet_campaign"."appointments"."active";--> statement-breakpoint
CREATE INDEX "campaign_appointment_dashboard_ix" ON "priyopet_campaign"."appointments" USING btree ("campaign_id","status","day_id");--> statement-breakpoint
CREATE INDEX "campaign_appointment_history_ix" ON "priyopet_campaign"."appointments" USING btree ("campaign_id","created_at" DESC NULLS LAST,"public_id" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "campaign_appointment_day_ix" ON "priyopet_campaign"."appointments" USING btree ("campaign_id","day_id");--> statement-breakpoint
CREATE INDEX "campaign_guardian_search_ix" ON "priyopet_campaign"."appointments" USING gin ("guardian_name" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "campaign_pet_search_ix" ON "priyopet_campaign"."appointments" USING gin ("pet_name" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "campaign_phone_search_ix" ON "priyopet_campaign"."appointments" USING gin ("guardian_phone" gin_trgm_ops);--> statement-breakpoint
CREATE UNIQUE INDEX "campaign_active_reference_ux" ON "priyopet_campaign"."campaign_payment_claims" USING btree ("campaign_id","normalized_reference") WHERE "priyopet_campaign"."campaign_payment_claims"."active_claim" AND "priyopet_campaign"."campaign_payment_claims"."normalized_reference" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "campaign_reference_lookup_ix" ON "priyopet_campaign"."campaign_payment_claims" USING btree ("normalized_reference","status");--> statement-breakpoint
CREATE INDEX "campaign_claim_status_ix" ON "priyopet_campaign"."campaign_payment_claims" USING btree ("campaign_id","status");--> statement-breakpoint
CREATE INDEX "campaign_reference_search_ix" ON "priyopet_campaign"."campaign_payment_claims" USING gin ("reference" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "files_cleanup_state_ix" ON "priyopet_files"."asset_cleanup" USING btree ("state","updated_at");--> statement-breakpoint
CREATE INDEX "campaign_intent_pending_ix" ON "priyopet_campaign"."campaign_notification_intents" USING btree ("created_at") WHERE "priyopet_campaign"."campaign_notification_intents"."state" = 'Pending';--> statement-breakpoint
CREATE INDEX "files_asset_url_ix" ON "priyopet_files"."asset_delivery_urls" USING btree ("asset_id");
--> statement-breakpoint
CREATE FUNCTION "priyopet_campaign".protect_slot_schedule() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='UPDATE' AND (NEW.appointment_id, NEW.campaign_id, NEW.day_id, NEW.slot_number) IS DISTINCT FROM
    (OLD.appointment_id, OLD.campaign_id, OLD.day_id, OLD.slot_number) THEN
    RAISE EXCEPTION 'Slot identity cannot be reassigned' USING ERRCODE = '23514';
  END IF;
  PERFORM 1 FROM "priyopet_campaign".campaigns WHERE id = NEW.campaign_id FOR UPDATE;
  IF NOT EXISTS (SELECT 1 FROM "priyopet_campaign".campaign_days d JOIN "priyopet_campaign".campaigns c ON c.id = d.campaign_id
    WHERE d.id = NEW.day_id AND d.campaign_id = NEW.campaign_id AND d.configured
      AND NEW.slot_number BETWEEN 1 AND coalesce(d.capacity_override,c.max_slots_per_day)
      AND c.start_minute + c.slot_duration_minutes * NEW.slot_number <= 1440) THEN
    RAISE EXCEPTION 'Slot is outside the campaign schedule' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER campaign_slot_schedule_guard BEFORE INSERT OR UPDATE ON "priyopet_campaign".campaign_slot_claims
FOR EACH ROW EXECUTE FUNCTION "priyopet_campaign".protect_slot_schedule();
--> statement-breakpoint
CREATE FUNCTION "priyopet_campaign".protect_configured_capacity() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_TABLE_NAME = 'campaigns' THEN
    IF EXISTS (SELECT 1 FROM "priyopet_campaign".campaign_days d
      LEFT JOIN "priyopet_campaign".campaign_slot_claims s ON s.day_id=d.id
      WHERE d.campaign_id=NEW.id AND d.configured AND (d.capacity_override > NEW.max_slots_per_day
       OR s.slot_number > coalesce(d.capacity_override,NEW.max_slots_per_day)
       OR (s.slot_number IS NOT NULL AND (OLD.start_minute <> NEW.start_minute OR OLD.slot_duration_minutes <> NEW.slot_duration_minutes)))) THEN
      RAISE EXCEPTION 'Campaign changes conflict with an active schedule' USING ERRCODE = '23514';
    END IF;
  ELSE
    PERFORM 1 FROM "priyopet_campaign".campaigns WHERE id = NEW.campaign_id FOR UPDATE;
    IF EXISTS (SELECT 1 FROM "priyopet_campaign".campaigns c LEFT JOIN "priyopet_campaign".campaign_slot_claims s ON s.day_id=NEW.id
      WHERE c.id=NEW.campaign_id AND (NEW.capacity_override > c.max_slots_per_day
        OR (s.slot_number IS NOT NULL AND (NOT NEW.configured OR s.slot_number > coalesce(NEW.capacity_override,c.max_slots_per_day))))) THEN
      RAISE EXCEPTION 'Day changes conflict with an active schedule' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER campaign_capacity_guard BEFORE UPDATE ON "priyopet_campaign".campaigns
FOR EACH ROW EXECUTE FUNCTION "priyopet_campaign".protect_configured_capacity();
--> statement-breakpoint
CREATE TRIGGER campaign_day_capacity_guard BEFORE INSERT OR UPDATE ON "priyopet_campaign".campaign_days
FOR EACH ROW EXECUTE FUNCTION "priyopet_campaign".protect_configured_capacity();
--> statement-breakpoint
CREATE FUNCTION "priyopet_campaign".check_booking_state() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE booking uuid;
BEGIN
  IF TG_TABLE_NAME = 'appointments' THEN booking := NEW.id;
  ELSIF TG_OP = 'DELETE' THEN booking := OLD.appointment_id;
  ELSE booking := NEW.appointment_id;
  END IF;
  IF booking IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM "priyopet_campaign".appointments a
    LEFT JOIN "priyopet_campaign".campaign_slot_claims s ON s.appointment_id=a.id
    LEFT JOIN "priyopet_campaign".campaign_payment_claims c ON c.appointment_id=a.id
    LEFT JOIN "priyopet_campaign".campaign_payment_decisions d ON d.appointment_id=a.id
    WHERE a.id=booking AND a.active=(s.appointment_id IS NOT NULL)
      AND (a.legacy_id IS NOT NULL OR (c.appointment_id IS NOT NULL AND c.reference IS NOT NULL AND c.amount_minor IS NOT NULL AND c.status IS NOT NULL
        AND (c.status <> 'Rejected' OR a.status = 'Cancelled')
        AND (a.status NOT IN ('Confirmed','Completed') OR c.status = 'Verified')))
      AND (c.appointment_id IS NULL OR c.active_claim=a.active)
      AND ((c.status IS NULL OR c.status='Pending Verification') AND d.appointment_id IS NULL OR c.status=d.outcome)
  ) THEN
    RAISE EXCEPTION 'Booking, slot and payment evidence disagree' USING ERRCODE = '23514';
  END IF;
  RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER campaign_booking_evidence_guard AFTER INSERT OR UPDATE ON "priyopet_campaign".appointments
DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION "priyopet_campaign".check_booking_state();
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER campaign_slot_evidence_guard AFTER INSERT OR UPDATE OR DELETE ON "priyopet_campaign".campaign_slot_claims
DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION "priyopet_campaign".check_booking_state();
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER campaign_claim_evidence_guard AFTER INSERT OR UPDATE OR DELETE ON "priyopet_campaign".campaign_payment_claims
DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION "priyopet_campaign".check_booking_state();
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER campaign_decision_evidence_guard AFTER INSERT ON "priyopet_campaign".campaign_payment_decisions
DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION "priyopet_campaign".check_booking_state();
--> statement-breakpoint
CREATE FUNCTION "priyopet_campaign".protect_campaign_evidence() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='UPDATE' THEN
    IF TG_TABLE_NAME='appointments' AND
      (to_jsonb(OLD) - ARRAY['status','active','archived','notes','revision','updated_at']) =
      (to_jsonb(NEW) - ARRAY['status','active','archived','notes','revision','updated_at']) THEN RETURN NEW; END IF;
    IF TG_TABLE_NAME='campaign_payment_claims' AND
      (to_jsonb(OLD) - ARRAY['status','active_claim']) = (to_jsonb(NEW) - ARRAY['status','active_claim']) THEN
      IF OLD.status IS NOT DISTINCT FROM NEW.status OR OLD.status='Pending Verification' THEN RETURN NEW; END IF;
    END IF;
  END IF;
  RAISE EXCEPTION 'Campaign evidence is immutable' USING ERRCODE = '23514';
END;
$$;
--> statement-breakpoint
CREATE TRIGGER campaign_snapshot_protect BEFORE UPDATE OR DELETE ON "priyopet_campaign".appointments
FOR EACH ROW EXECUTE FUNCTION "priyopet_campaign".protect_campaign_evidence();
--> statement-breakpoint
CREATE TRIGGER campaign_payment_claim_protect BEFORE UPDATE OR DELETE ON "priyopet_campaign".campaign_payment_claims
FOR EACH ROW EXECUTE FUNCTION "priyopet_campaign".protect_campaign_evidence();
--> statement-breakpoint
CREATE TRIGGER campaign_payment_decision_protect BEFORE UPDATE OR DELETE ON "priyopet_campaign".campaign_payment_decisions
FOR EACH ROW EXECUTE FUNCTION "priyopet_campaign".protect_campaign_evidence();
--> statement-breakpoint
CREATE TRIGGER campaign_history_protect BEFORE UPDATE OR DELETE ON "priyopet_campaign".appointment_history
FOR EACH ROW EXECUTE FUNCTION "priyopet_campaign".protect_campaign_evidence();
--> statement-breakpoint
CREATE TRIGGER campaign_request_protect BEFORE UPDATE OR DELETE ON "priyopet_campaign".appointment_requests
FOR EACH ROW EXECUTE FUNCTION "priyopet_campaign".protect_campaign_evidence();
--> statement-breakpoint
CREATE FUNCTION "priyopet_files".guard_public_image_reference() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE link text; asset "priyopet_files".assets%ROWTYPE;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext(TG_ARGV[0]), 30906);
  IF TG_TABLE_NAME='product_images' THEN
    IF NEW.detached_at IS NOT NULL THEN RETURN NEW; END IF;
    link := NEW.url;
  ELSE
    link := NEW.image;
  END IF;
  IF link IS NULL OR link = '' THEN RETURN NEW; END IF;
  SELECT a.* INTO asset FROM "priyopet_files".assets a
    JOIN "priyopet_files".asset_delivery_urls u ON u.asset_id=a.id WHERE u.url=link;
  IF NOT FOUND AND link LIKE 'https://res.cloudinary.com/%/image/upload/%' THEN
    -- Ambiguous old CDN transformations can block a reference, never establish ownership.
    IF EXISTS (SELECT 1 FROM "priyopet_files".assets a JOIN "priyopet_files".asset_delivery_urls u ON u.asset_id=a.id
      WHERE split_part(u.url,'/',4)=split_part(link,'/',4) AND u.url LIKE 'https://res.cloudinary.com/%/image/upload/%'
        AND (a.visibility='private' OR a.state IN ('Queued','Removing','Failed','Uncertain','Removed'))
        AND (ends_with(regexp_replace(split_part(link,'?',1),'\.[[:alnum:]]+$',''),'/'||a.provider_key) OR position('%' in link)>0)) THEN
      RAISE EXCEPTION 'Asset association is unavailable' USING ERRCODE = '23514', CONSTRAINT = 'files_product_reference_guard';
    END IF;
    RETURN NEW;
  END IF;
  IF asset.id IS NULL THEN RETURN NEW; END IF;
  IF asset.visibility <> 'public' OR asset.purpose <> 'product' OR asset.state IN ('Queued','Removing','Failed','Uncertain','Removed') THEN
    RAISE EXCEPTION 'Asset association is unavailable' USING ERRCODE = '23514', CONSTRAINT = 'files_product_reference_guard';
  END IF;
  IF TG_TABLE_NAME='product_images' AND asset.state='Available' THEN
    IF asset.uploaded_by::text IS DISTINCT FROM nullif(current_setting('priyopet.asset_actor',true),'')
      AND NOT EXISTS (SELECT 1 FROM "priyopet_commerce".product_images p JOIN "priyopet_files".asset_delivery_urls u ON u.url=p.url
        WHERE u.asset_id=asset.id AND (p.detached_at IS NULL OR p.product_id=NEW.product_id))
      AND NOT EXISTS (SELECT 1 FROM "priyopet_sales".order_lines l JOIN "priyopet_files".asset_delivery_urls u ON u.url=l.image WHERE u.asset_id=asset.id) THEN
      RAISE EXCEPTION 'Asset is owned by a different staff draft' USING ERRCODE = '23514', CONSTRAINT = 'files_product_reference_guard';
    END IF;
    NEW.provider_public_id := asset.provider_key;
    NEW.registry_confirmed := true;
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER files_product_guard BEFORE INSERT OR UPDATE ON "priyopet_commerce".product_images
FOR EACH ROW EXECUTE FUNCTION "priyopet_files".guard_public_image_reference('priyopet_files');
--> statement-breakpoint
CREATE TRIGGER files_order_snapshot_guard BEFORE INSERT ON "priyopet_sales".order_lines
FOR EACH ROW WHEN (NEW.image IS NOT NULL AND NEW.image <> '') EXECUTE FUNCTION "priyopet_files".guard_public_image_reference('priyopet_files');
--> statement-breakpoint
CREATE FUNCTION "priyopet_files".protect_alias_identity() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext(TG_ARGV[0]),30906);
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'Delivery ownership history is immutable' USING ERRCODE = '23514';
  END IF;
  IF EXISTS (SELECT 1 FROM "priyopet_files".assets WHERE id=NEW.asset_id AND visibility='private') AND
    (EXISTS (SELECT 1 FROM "priyopet_commerce".product_images WHERE url=NEW.url)
     OR EXISTS (SELECT 1 FROM "priyopet_sales".order_lines WHERE image=NEW.url)) THEN
    RAISE EXCEPTION 'A private asset cannot own a public reference' USING ERRCODE = '23514', CONSTRAINT = 'files_product_reference_guard';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER files_alias_guard BEFORE INSERT OR UPDATE OR DELETE ON "priyopet_files".asset_delivery_urls
FOR EACH ROW EXECUTE FUNCTION "priyopet_files".protect_alias_identity('priyopet_files');
--> statement-breakpoint
CREATE INDEX files_current_product_image_url_ix ON "priyopet_commerce".product_images(url) WHERE detached_at IS NULL;
--> statement-breakpoint
CREATE INDEX files_order_image_url_ix ON "priyopet_sales".order_lines(image) WHERE image IS NOT NULL;
