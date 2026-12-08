CREATE TABLE assignment_sequences (
  year integer PRIMARY KEY,
  last_number integer NOT NULL CHECK (last_number > 0)
);
CREATE TABLE issued_assignment_numbers (
  number text PRIMARY KEY,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
  letter_id text NOT NULL
);
CREATE TABLE meeting_executive_memos (
  meeting_id uuid PRIMARY KEY REFERENCES corporate_meetings(id) ON DELETE CASCADE,
  source_version integer NOT NULL,
  memo jsonb NOT NULL
);
CREATE TABLE lesson_documents (
  id uuid PRIMARY KEY,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
  record jsonb NOT NULL
);
CREATE INDEX lesson_documents_project_idx ON lesson_documents(project_id);

ALTER TABLE users ADD COLUMN appearance jsonb NOT NULL DEFAULT '{}';
ALTER TABLE sessions ADD COLUMN public_id uuid NOT NULL DEFAULT gen_random_uuid();
CREATE UNIQUE INDEX sessions_public_id_idx ON sessions(public_id);

CREATE TABLE session_document_branding (
  session_id uuid REFERENCES sessions(public_id) ON DELETE CASCADE,
  scope text NOT NULL,
  logo text NOT NULL,
  PRIMARY KEY(session_id, scope)
);
ALTER TABLE issued_assignment_numbers ADD COLUMN logo text NOT NULL DEFAULT '';

ALTER TABLE projects
  ADD COLUMN source text CHECK (source IN ('manual', 'excel', 'simpro')),
  ADD COLUMN sales_contact text NOT NULL DEFAULT '',
  ADD COLUMN resource_count integer CHECK (resource_count >= 0),
  ADD COLUMN billing_terms text NOT NULL DEFAULT '',
  ADD COLUMN contract_notes text NOT NULL DEFAULT '';
