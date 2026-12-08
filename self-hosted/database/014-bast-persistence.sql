-- Extend the existing versioned workspace archive without replacing existing records.
ALTER TABLE workspace_documents DROP CONSTRAINT workspace_documents_kind_check;
ALTER TABLE workspace_documents ADD CONSTRAINT workspace_documents_kind_check
 CHECK(kind IN ('assignment','risk','mom','operations','logbook','bast'));
ALTER TABLE workspace_document_revisions DROP CONSTRAINT workspace_document_revisions_kind_check;
ALTER TABLE workspace_document_revisions ADD CONSTRAINT workspace_document_revisions_kind_check
 CHECK(kind IN ('assignment','risk','mom','operations','logbook','lesson-learned','bast'));
