ALTER TABLE documents ADD COLUMN IF NOT EXISTS scan_state text NOT NULL DEFAULT 'unknown';
CREATE INDEX IF NOT EXISTS documents_quarantine_idx ON documents(id) WHERE scan_state='infected';
