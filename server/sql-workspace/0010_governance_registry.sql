CREATE TABLE priyopet_workspace.workspace_settings (
  key text PRIMARY KEY, value jsonb NOT NULL, revision integer NOT NULL DEFAULT 1 CHECK(revision>0),
  updated_by uuid NOT NULL REFERENCES priyopet_identity.accounts(id), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE priyopet_workspace.role_restrictions (
  role text NOT NULL CHECK(role IN ('doctor','receptionist','manager','admin')),
  area text NOT NULL CHECK(area IN ('registry','clinical','inventory','billing','communications','reports')),
  added_by uuid NOT NULL REFERENCES priyopet_identity.accounts(id), added_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(role,area)
);
ALTER TABLE priyopet_workspace.audit ADD COLUMN before_state jsonb, ADD COLUMN after_state jsonb;
ALTER TABLE priyopet_workspace.clients ADD COLUMN merged_into uuid REFERENCES priyopet_workspace.clients(id);
ALTER TABLE priyopet_workspace.clients ADD CONSTRAINT workspace_client_merge_archive
 CHECK(merged_into IS NULL OR (merged_into<>id AND archived_at IS NOT NULL AND linked_customer IS NULL));
CREATE INDEX workspace_client_merge_target ON priyopet_workspace.clients(merged_into) WHERE merged_into IS NOT NULL;
CREATE TABLE priyopet_workspace.client_merge_reviews (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 source_id uuid NOT NULL REFERENCES priyopet_workspace.clients(id), target_id uuid NOT NULL REFERENCES priyopet_workspace.clients(id),
 source_revision integer NOT NULL, target_revision integer NOT NULL, reason text NOT NULL,
 proposed_by uuid NOT NULL REFERENCES priyopet_identity.accounts(id), proposed_at timestamptz NOT NULL DEFAULT now(),
 decision text CHECK(decision IN ('approved','declined')), decided_by uuid REFERENCES priyopet_identity.accounts(id), decided_at timestamptz,
 CHECK(source_id<>target_id), CHECK((decision IS NULL)=(decided_at IS NULL) AND (decision IS NULL)=(decided_by IS NULL)),
 CHECK(decided_by IS NULL OR decided_by<>proposed_by)
);
CREATE UNIQUE INDEX workspace_merge_review_pair ON priyopet_workspace.client_merge_reviews(source_id,target_id) WHERE decision IS NULL;
CREATE TABLE priyopet_workspace.staff_preferences (
 account_id uuid PRIMARY KEY REFERENCES priyopet_identity.accounts(id),
 locale text NOT NULL CHECK(locale IN ('bn-BD','en-BD')), changed_at timestamptz NOT NULL DEFAULT now()
);
