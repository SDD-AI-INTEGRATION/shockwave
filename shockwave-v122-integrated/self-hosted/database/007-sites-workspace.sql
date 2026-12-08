CREATE TABLE workspace_documents (
  kind text NOT NULL CHECK(kind IN ('assignment','risk','mom','operations','logbook')),
  id text NOT NULL,
  owner_id uuid NOT NULL REFERENCES users(id),
  project_id uuid REFERENCES projects(id),
  data jsonb NOT NULL,
  version integer NOT NULL CHECK(version>0),
  updated timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(kind,id)
);
CREATE INDEX workspace_documents_project ON workspace_documents(project_id,kind);
CREATE SEQUENCE workspace_project_codes;
ALTER TABLE projects ADD COLUMN contract_dates_unset boolean NOT NULL DEFAULT false;
ALTER TABLE projects ADD COLUMN pm_unassigned boolean NOT NULL DEFAULT false;
ALTER TABLE sessions ADD COLUMN sites_branding jsonb NOT NULL DEFAULT '{"global":"","menus":{}}';
ALTER TABLE corporate_meetings ADD COLUMN moderator_id uuid REFERENCES users(id) ON DELETE SET NULL;
UPDATE corporate_meetings m SET moderator_id=u.id FROM users u
WHERE m.moderator=u.name AND (SELECT count(*) FROM users WHERE name=m.moderator)=1;
