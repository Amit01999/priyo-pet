CREATE TABLE priyopet_workspace.private_object_copies (
 file_id uuid NOT NULL REFERENCES priyopet_workspace.private_files(id),
 store text NOT NULL CHECK(length(store) BETWEEN 1 AND 48),
 content_digest text NOT NULL CHECK(content_digest ~ '^[a-f0-9]{64}$'),
 verified_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(file_id,store)
);
CREATE TABLE priyopet_workspace.private_object_attempts (
 file_id uuid NOT NULL REFERENCES priyopet_workspace.private_files(id),
 store text NOT NULL CHECK(length(store) BETWEEN 1 AND 48),
 available_at timestamptz NOT NULL,
 failure_count integer NOT NULL DEFAULT 0 CHECK(failure_count BETWEEN 0 AND 100),
 PRIMARY KEY(file_id,store)
);
