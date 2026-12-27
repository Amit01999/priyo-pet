ALTER TABLE priyopet_workspace.backup_runs ADD COLUMN separate_copy_at timestamptz;
ALTER TABLE priyopet_workspace.backup_runs ADD COLUMN local_pruned_at timestamptz;
ALTER TABLE priyopet_workspace.backup_runs ADD CONSTRAINT workspace_pruned_after_copy
 CHECK(local_pruned_at IS NULL OR separate_copy_at IS NOT NULL);
