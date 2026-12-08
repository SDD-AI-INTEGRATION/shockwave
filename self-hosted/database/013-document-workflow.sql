-- Additive document history; existing records retain their current version.
CREATE TABLE risk_document_sequences (
 year integer PRIMARY KEY CHECK(year BETWEEN 2000 AND 2099),
 last_number bigint NOT NULL CHECK(last_number>0)
);
INSERT INTO risk_document_sequences(year,last_number)
SELECT (m)[2]::integer,max((m)[1]::bigint)
FROM (SELECT regexp_match(data#>>'{fields,number}','^([0-9]{1,9})/PR/PMO-SDD/[IVX]+/(20[0-9]{2})$') AS m FROM workspace_documents WHERE kind='risk') s
WHERE m IS NOT NULL AND (m)[1]::bigint>0 GROUP BY (m)[2];
CREATE TABLE workspace_document_revisions (
 kind text NOT NULL CHECK(kind IN ('assignment','risk','mom','operations','logbook','lesson-learned')),
 document_id text NOT NULL,
 version integer NOT NULL CHECK(version>0),
 owner_id uuid REFERENCES users(id) ON DELETE SET NULL,
 project_id uuid REFERENCES projects(id) ON DELETE SET NULL,
 actor_id uuid REFERENCES users(id) ON DELETE SET NULL,
 recorded_at timestamptz NOT NULL DEFAULT now(),
 event text NOT NULL CHECK(event IN ('baseline','saved','published','finalized','deleted')),
 content_hash text NOT NULL CHECK(content_hash ~ '^[a-f0-9]{64}$'),
 content jsonb CHECK(content IS NULL OR octet_length(content::text)<=65536),
 PRIMARY KEY(kind,document_id,version)
);
INSERT INTO workspace_document_revisions(kind,document_id,version,owner_id,project_id,recorded_at,event,content_hash)
SELECT kind,id,version,owner_id,project_id,updated,'baseline',encode(pg_catalog.sha256(pg_catalog.convert_to(data::text,'UTF8')),'hex') FROM workspace_documents;
INSERT INTO workspace_document_revisions(kind,document_id,version,project_id,recorded_at,event,content_hash)
SELECT 'lesson-learned',id::text,(record->>'version')::integer,project_id,(record->>'updatedAt')::timestamptz,'baseline',encode(pg_catalog.sha256(pg_catalog.convert_to(record::text,'UTF8')),'hex') FROM lesson_documents;
