-- Meter existing image-bearing workspace documents before the quota query
-- starts including every workspace kind. The encoded JSON size is a
-- conservative upper bound for the decoded image bytes stored in PostgreSQL.
UPDATE workspace_documents
SET attachment_bytes=greatest(attachment_bytes,octet_length(data::text))
WHERE kind IN ('mom','risk','assignment');

CREATE INDEX IF NOT EXISTS workspace_image_uploads_recent ON audit_logs(user_id,created_at)
WHERE action='workspace.images.uploaded';
