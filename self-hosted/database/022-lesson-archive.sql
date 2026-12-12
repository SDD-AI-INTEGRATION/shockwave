ALTER TABLE lesson_documents ADD COLUMN deleted_at timestamptz;
ALTER TABLE lesson_documents ADD COLUMN deleted_by uuid REFERENCES users(id) ON DELETE SET NULL;
