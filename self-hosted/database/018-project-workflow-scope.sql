-- Operational workflow membership is separate from immutable finance uploads.
-- Only an explicitly integrated publication replaces this membership.
CREATE TABLE project_workflow_scope (
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
 snapshot_id uuid NOT NULL REFERENCES portfolio_snapshots(id) ON DELETE RESTRICT,
 version integer NOT NULL DEFAULT 1 CHECK(version>0),
 needs_sync boolean NOT NULL DEFAULT false
);
CREATE TABLE project_workflow_scope_members (
 snapshot_id uuid NOT NULL REFERENCES portfolio_snapshots(id) ON DELETE RESTRICT,
 project_id uuid NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
 ordinal integer NOT NULL CHECK(ordinal>=0),
 PRIMARY KEY(snapshot_id,project_id)
);
CREATE INDEX project_workflow_scope_order ON project_workflow_scope_members(snapshot_id,ordinal,project_id);

-- A removed draft entry retains its review and can return under the same UUID.
-- Final archives retain their original visible queue.
ALTER TABLE corporate_meeting_projects
 ADD COLUMN inactive boolean NOT NULL DEFAULT false,
 ADD COLUMN scope_order integer NOT NULL DEFAULT 0;

-- Recognize only prior publications with recorded operational integration.
-- Snapshot-only uploads, including newer finance revisions, do not opt in.
INSERT INTO project_workflow_scope(singleton,snapshot_id,needs_sync)
 SELECT true,s.id,true FROM portfolio_snapshots s
 WHERE EXISTS(SELECT 1 FROM audit_logs a WHERE a.action='portfolio.projects.reconciled' AND a.resource_id=s.id::text)
 ORDER BY s.created_at DESC,s.id DESC LIMIT 1;
INSERT INTO project_workflow_scope_members(snapshot_id,project_id,ordinal)
 SELECT r.snapshot_id,r.project_id,min(r.source_row) FROM portfolio_snapshot_rows r
 JOIN project_workflow_scope s ON s.snapshot_id=r.snapshot_id
 WHERE r.project_id IS NOT NULL GROUP BY r.snapshot_id,r.project_id;
