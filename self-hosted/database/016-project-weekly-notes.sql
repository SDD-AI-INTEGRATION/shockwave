-- G5.3: independent editable weekly notes; no rewrite of workbook snapshots or projects.
CREATE TABLE project_weekly_notes (
 project_id uuid PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
 last_week text NOT NULL CHECK(char_length(last_week)<=16000),
 current_week text NOT NULL CHECK(char_length(current_week)<=16000),
 updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
 updated_at timestamptz NOT NULL DEFAULT now()
);
