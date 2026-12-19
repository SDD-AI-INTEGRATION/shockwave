-- Persistent, encrypted-at-application-layer assistant memory and authorized knowledge index.
-- No existing PMO/Finance/RBAC data is rewritten.
CREATE TABLE IF NOT EXISTS assistant_conversations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  scope_fingerprint text NOT NULL CHECK(length(scope_fingerprint)=64),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS assistant_conversations_user_recent
  ON assistant_conversations(user_id,updated_at DESC);

CREATE TABLE IF NOT EXISTS assistant_conversation_turns (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  conversation_id uuid NOT NULL REFERENCES assistant_conversations(id) ON DELETE CASCADE,
  question_encrypted bytea NOT NULL,
  answer_encrypted bytea NOT NULL,
  mode text NOT NULL DEFAULT 'rules' CHECK(length(mode)<=24),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS assistant_conversation_turns_recent
  ON assistant_conversation_turns(conversation_id,id DESC);

CREATE TABLE IF NOT EXISTS assistant_knowledge_chunks (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  source_key text NOT NULL,
  required_menu text NOT NULL CHECK(required_menu IN ('assistant','operations','risks','actions','documents')),
  source_name text NOT NULL,
  excerpt text NOT NULL CHECK(length(excerpt)<=2000),
  content_sha text NOT NULL,
  embedding_model text,
  indexed_at timestamptz NOT NULL DEFAULT now(),
  search_document tsvector GENERATED ALWAYS AS (to_tsvector('simple',coalesce(excerpt,''))) STORED,
  UNIQUE(project_id,source_key)
);
CREATE INDEX IF NOT EXISTS assistant_knowledge_project_menu
  ON assistant_knowledge_chunks(project_id,required_menu);
CREATE INDEX IF NOT EXISTS assistant_knowledge_fts
  ON assistant_knowledge_chunks USING gin(search_document);

-- pgvector is opportunistic: don't break an existing installation where the
-- OS extension has not been provisioned. Vector queries fail closed to FTS.
DO $$
BEGIN
  IF EXISTS(SELECT 1 FROM pg_available_extensions WHERE name='vector') THEN
    BEGIN
      EXECUTE 'CREATE EXTENSION IF NOT EXISTS vector';
    EXCEPTION WHEN insufficient_privilege THEN
      RAISE NOTICE 'pgvector requires database extension privileges; lexical retrieval stays available';
    END;
  END IF;
  IF EXISTS(SELECT 1 FROM pg_extension WHERE extname='vector') THEN
    EXECUTE 'ALTER TABLE assistant_knowledge_chunks ADD COLUMN IF NOT EXISTS embedding vector(1536)';
  END IF;
END $$;
