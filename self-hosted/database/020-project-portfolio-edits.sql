CREATE TABLE project_portfolio_edits (
  snapshot_id uuid NOT NULL REFERENCES portfolio_snapshots(id) ON DELETE RESTRICT,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  fields jsonb NOT NULL CHECK (jsonb_typeof(fields) = 'object'),
  PRIMARY KEY (snapshot_id, project_id)
);
