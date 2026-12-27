-- Keep permanent reservations independently of editable/deletable document rows.
-- The hash bounds the unique index for old document labels of arbitrary length.
-- No document content, published number, or assignment logo is rewritten here.
CREATE TABLE document_number_reservations (
  kind text NOT NULL CHECK(kind IN ('assignment','risk','mom','lesson-learned')),
  number_key text NOT NULL CHECK(number_key ~ '^[a-f0-9]{64}$'),
  number text NOT NULL,
  document_id text NOT NULL,
  PRIMARY KEY(kind,number_key)
);
CREATE TABLE document_number_sequences (
  kind text NOT NULL CHECK(kind IN ('mom','lesson-learned')),
  scope text NOT NULL,
  last_number bigint NOT NULL CHECK(last_number>0),
  PRIMARY KEY(kind,scope)
);
-- Existing issued assignment archives include the legacy project-module API.
INSERT INTO document_number_reservations(kind,number_key,number,document_id)
SELECT 'assignment',encode(pg_catalog.sha256(pg_catalog.convert_to(lower(regexp_replace(number,'^[[:space:]]+|[[:space:]]+$','','g')),'UTF8')),'hex'),number,letter_id
FROM issued_assignment_numbers WHERE regexp_replace(number,'^[[:space:]]+|[[:space:]]+$','','g')<>''
ORDER BY number,letter_id
ON CONFLICT DO NOTHING;
-- Prefer issued records if a historical label was already duplicated. Do not
-- renumber or fail to migrate records that predate the uniqueness guarantee.
INSERT INTO document_number_reservations(kind,number_key,number,document_id)
SELECT kind,encode(pg_catalog.sha256(pg_catalog.convert_to(lower(regexp_replace(data#>>'{fields,number}','^[[:space:]]+|[[:space:]]+$','','g')),'UTF8')),'hex'),data#>>'{fields,number}',id
FROM workspace_documents
WHERE kind IN ('assignment','risk','mom')
  AND (kind='risk' OR data#>>'{fields,issued}'='true')
  AND regexp_replace(data#>>'{fields,number}','^[[:space:]]+|[[:space:]]+$','','g')<>''
ORDER BY (data#>>'{fields,issued}'='true') DESC NULLS LAST,id
ON CONFLICT DO NOTHING;
INSERT INTO document_number_reservations(kind,number_key,number,document_id)
SELECT 'lesson-learned',encode(pg_catalog.sha256(pg_catalog.convert_to(lower(regexp_replace(record#>>'{data,number}','^[[:space:]]+|[[:space:]]+$','','g')),'UTF8')),'hex'),record#>>'{data,number}',id::text
FROM lesson_documents WHERE record->>'status'='FINAL'
  AND regexp_replace(record#>>'{data,number}','^[[:space:]]+|[[:space:]]+$','','g')<>''
ORDER BY id
ON CONFLICT DO NOTHING;
