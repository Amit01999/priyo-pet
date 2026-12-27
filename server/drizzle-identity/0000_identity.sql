CREATE SCHEMA "priyopet_identity";
--> statement-breakpoint
CREATE TABLE "priyopet_identity"."accounts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"realm" text NOT NULL,
	"staff_role" text,
	"public_id" text NOT NULL,
	"legacy_id" text,
	"name" text NOT NULL,
	"email" text NOT NULL,
	"phone" text,
	"address" text,
	"district" text,
	"preferred_locale" text,
	"active" boolean DEFAULT true NOT NULL,
	"generation" integer DEFAULT 0 NOT NULL,
	"mfa_required" boolean DEFAULT false NOT NULL,
	"mfa_failures" integer DEFAULT 0 NOT NULL,
	"mfa_window_ends_at" timestamp with time zone,
	"archived_at" timestamp with time zone,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "identity_realm_role_ck" CHECK (("priyopet_identity"."accounts"."realm" = 'customer' AND "priyopet_identity"."accounts"."staff_role" IS NULL AND NOT "priyopet_identity"."accounts"."mfa_required") OR
      ("priyopet_identity"."accounts"."realm" = 'staff' AND "priyopet_identity"."accounts"."staff_role" IS NOT NULL AND "priyopet_identity"."accounts"."staff_role" IN ('admin','superadmin','doctor','receptionist','manager'))),
	CONSTRAINT "identity_public_format_ck" CHECK ("priyopet_identity"."accounts"."public_id" ~ '^[a-f0-9]{24}$' AND ("priyopet_identity"."accounts"."legacy_id" IS NULL OR "priyopet_identity"."accounts"."legacy_id" = "priyopet_identity"."accounts"."public_id")),
	CONSTRAINT "identity_canonical_email_ck" CHECK ("priyopet_identity"."accounts"."email" = lower(btrim("priyopet_identity"."accounts"."email")) AND length("priyopet_identity"."accounts"."email") BETWEEN 1 AND 254),
	CONSTRAINT "identity_account_state_ck" CHECK ("priyopet_identity"."accounts"."generation" >= 0 AND "priyopet_identity"."accounts"."mfa_failures" >= 0 AND ("priyopet_identity"."accounts"."archived_at" IS NULL OR NOT "priyopet_identity"."accounts"."active")),
	CONSTRAINT "identity_locale_ck" CHECK ("priyopet_identity"."accounts"."preferred_locale" IS NULL OR "priyopet_identity"."accounts"."preferred_locale" IN ('en-BD','bn-BD'))
);
--> statement-breakpoint
CREATE TABLE "priyopet_identity"."security_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"realm" text NOT NULL,
	"subject_id" uuid,
	"actor_id" uuid,
	"actor_kind" text NOT NULL,
	"event" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "identity_audit_actor_ck" CHECK ("priyopet_identity"."security_events"."realm" IN ('staff','customer') AND (
      ("priyopet_identity"."security_events"."actor_kind" IN ('staff','self') AND "priyopet_identity"."security_events"."actor_id" IS NOT NULL) OR
      ("priyopet_identity"."security_events"."actor_kind" IN ('anonymous','system') AND "priyopet_identity"."security_events"."actor_id" IS NULL))),
	CONSTRAINT "identity_audit_event_ck" CHECK ("priyopet_identity"."security_events"."event" IN ('account.created','account.activated','account.deactivated',
      'login.succeeded','login.failed','session.revoked','sessions.invalidated','session.replayed','password.changed',
      'mfa.pending','mfa.activated','mfa.reset','mfa.failed','mfa.recovery_used'))
);
--> statement-breakpoint
CREATE TABLE "priyopet_identity"."mfa_challenges" (
	"id" text PRIMARY KEY NOT NULL,
	"account_id" uuid NOT NULL,
	"factor_id" uuid NOT NULL,
	"generation" integer NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"consumed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "identity_challenge_digest_ck" CHECK ("priyopet_identity"."mfa_challenges"."id" ~ '^[a-f0-9]{64}$' AND "priyopet_identity"."mfa_challenges"."generation" >= 0)
);
--> statement-breakpoint
CREATE TABLE "priyopet_identity"."password_credentials" (
	"account_id" uuid PRIMARY KEY NOT NULL,
	"hash" text NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "identity_bcrypt_ck" CHECK ("priyopet_identity"."password_credentials"."hash" ~ '^[$]2[aby][$](0[4-9]|1[0-6])[$][./A-Za-z0-9]{53}$')
);
--> statement-breakpoint
CREATE TABLE "priyopet_identity"."mfa_factors" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"account_id" uuid NOT NULL,
	"status" text NOT NULL,
	"generation" integer NOT NULL,
	"sealed_secret" text,
	"enrollment_hash" text,
	"enrollment_expires_at" timestamp with time zone,
	"last_step" integer,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "identity_factor_state_ck" CHECK (
      ("priyopet_identity"."mfa_factors"."status" = 'pending' AND "priyopet_identity"."mfa_factors"."sealed_secret" IS NOT NULL AND "priyopet_identity"."mfa_factors"."enrollment_hash" IS NOT NULL AND "priyopet_identity"."mfa_factors"."enrollment_expires_at" IS NOT NULL) OR
      ("priyopet_identity"."mfa_factors"."status" = 'active' AND "priyopet_identity"."mfa_factors"."sealed_secret" IS NOT NULL AND "priyopet_identity"."mfa_factors"."enrollment_hash" IS NULL AND "priyopet_identity"."mfa_factors"."enrollment_expires_at" IS NULL AND "priyopet_identity"."mfa_factors"."last_step" IS NOT NULL) OR
      ("priyopet_identity"."mfa_factors"."status" = 'revoked' AND "priyopet_identity"."mfa_factors"."sealed_secret" IS NULL AND "priyopet_identity"."mfa_factors"."enrollment_hash" IS NULL AND "priyopet_identity"."mfa_factors"."enrollment_expires_at" IS NULL))
);
--> statement-breakpoint
CREATE TABLE "priyopet_identity"."mfa_recovery_codes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"factor_id" uuid NOT NULL,
	"digest" text NOT NULL,
	"used_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "identity_recovery_digest_ck" CHECK ("priyopet_identity"."mfa_recovery_codes"."digest" ~ '^[a-f0-9]{64}$')
);
--> statement-breakpoint
CREATE TABLE "priyopet_identity"."sessions" (
	"id" text PRIMARY KEY NOT NULL,
	"account_id" uuid NOT NULL,
	"generation" integer NOT NULL,
	"token_hash" text NOT NULL,
	"retired" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"revoked_at" timestamp with time zone,
	"mfa_verified" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "identity_session_state_ck" CHECK ("priyopet_identity"."sessions"."id" ~ '^[a-f0-9]{24}$' AND "priyopet_identity"."sessions"."generation" >= 0 AND
      "priyopet_identity"."sessions"."token_hash" ~ '^[a-f0-9]{64}$' AND jsonb_typeof("priyopet_identity"."sessions"."retired") = 'array' AND jsonb_array_length("priyopet_identity"."sessions"."retired") <= 32)
);
--> statement-breakpoint
ALTER TABLE "priyopet_identity"."accounts" ADD CONSTRAINT "accounts_created_by_accounts_id_fk" FOREIGN KEY ("created_by") REFERENCES "priyopet_identity"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "priyopet_identity"."security_events" ADD CONSTRAINT "security_events_subject_id_accounts_id_fk" FOREIGN KEY ("subject_id") REFERENCES "priyopet_identity"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "priyopet_identity"."security_events" ADD CONSTRAINT "security_events_actor_id_accounts_id_fk" FOREIGN KEY ("actor_id") REFERENCES "priyopet_identity"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "priyopet_identity"."mfa_challenges" ADD CONSTRAINT "mfa_challenges_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "priyopet_identity"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "priyopet_identity"."mfa_challenges" ADD CONSTRAINT "mfa_challenges_factor_id_mfa_factors_id_fk" FOREIGN KEY ("factor_id") REFERENCES "priyopet_identity"."mfa_factors"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "priyopet_identity"."password_credentials" ADD CONSTRAINT "password_credentials_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "priyopet_identity"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "priyopet_identity"."password_credentials" ADD CONSTRAINT "password_credentials_created_by_accounts_id_fk" FOREIGN KEY ("created_by") REFERENCES "priyopet_identity"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "priyopet_identity"."mfa_factors" ADD CONSTRAINT "mfa_factors_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "priyopet_identity"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "priyopet_identity"."mfa_factors" ADD CONSTRAINT "mfa_factors_created_by_accounts_id_fk" FOREIGN KEY ("created_by") REFERENCES "priyopet_identity"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "priyopet_identity"."mfa_recovery_codes" ADD CONSTRAINT "mfa_recovery_codes_factor_id_mfa_factors_id_fk" FOREIGN KEY ("factor_id") REFERENCES "priyopet_identity"."mfa_factors"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "priyopet_identity"."sessions" ADD CONSTRAINT "sessions_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "priyopet_identity"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "identity_realm_email_ux" ON "priyopet_identity"."accounts" USING btree ("realm","email");--> statement-breakpoint
CREATE UNIQUE INDEX "identity_realm_public_ux" ON "priyopet_identity"."accounts" USING btree ("realm","public_id");--> statement-breakpoint
CREATE UNIQUE INDEX "identity_realm_legacy_ux" ON "priyopet_identity"."accounts" USING btree ("realm","legacy_id") WHERE "priyopet_identity"."accounts"."legacy_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "identity_audit_subject_idx" ON "priyopet_identity"."security_events" USING btree ("subject_id","created_at");--> statement-breakpoint
CREATE INDEX "identity_challenge_account_idx" ON "priyopet_identity"."mfa_challenges" USING btree ("account_id");--> statement-breakpoint
CREATE INDEX "identity_challenge_expiry_idx" ON "priyopet_identity"."mfa_challenges" USING btree ("expires_at");--> statement-breakpoint
CREATE UNIQUE INDEX "identity_current_factor_ux" ON "priyopet_identity"."mfa_factors" USING btree ("account_id") WHERE "priyopet_identity"."mfa_factors"."status" <> 'revoked';--> statement-breakpoint
CREATE UNIQUE INDEX "identity_recovery_factor_digest_ux" ON "priyopet_identity"."mfa_recovery_codes" USING btree ("factor_id","digest");--> statement-breakpoint
CREATE INDEX "identity_sessions_live_idx" ON "priyopet_identity"."sessions" USING btree ("account_id") WHERE "priyopet_identity"."sessions"."revoked_at" IS NULL;--> statement-breakpoint
CREATE INDEX "identity_sessions_expiry_idx" ON "priyopet_identity"."sessions" USING btree ("expires_at");
--> statement-breakpoint
CREATE FUNCTION "priyopet_identity"."protect_security_events"() RETURNS trigger
LANGUAGE plpgsql AS $audit$
BEGIN
  RAISE insufficient_privilege USING MESSAGE = 'Identity security events are append-only';
END;
$audit$;
--> statement-breakpoint
CREATE TRIGGER "identity_security_events_append_only"
BEFORE UPDATE OR DELETE OR TRUNCATE ON "priyopet_identity"."security_events"
FOR EACH STATEMENT EXECUTE FUNCTION "priyopet_identity"."protect_security_events"();
