ALTER TABLE workspace_documents ADD COLUMN IF NOT EXISTS attachment_bytes bigint NOT NULL DEFAULT 0;
UPDATE workspace_documents d SET attachment_bytes=(
  SELECT coalesce(sum(length(file->>'data') / 4 * 3 -
    (length(file->>'data') - length(rtrim(file->>'data','=')))),0)
  FROM jsonb_array_elements(d.data->'entries') entry
  CROSS JOIN LATERAL jsonb_array_elements(entry->'files') file
) WHERE kind='logbook';
CREATE INDEX IF NOT EXISTS logbook_uploads_recent ON audit_logs(user_id,created_at)
  WHERE action='logbook.files.uploaded';
