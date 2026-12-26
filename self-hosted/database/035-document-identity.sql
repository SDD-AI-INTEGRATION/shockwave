CREATE TABLE document_identity (
  singleton boolean PRIMARY KEY CHECK (singleton),
  identity jsonb NOT NULL CHECK (jsonb_typeof(identity) = 'object')
);