-- G5.2: additive original-file metadata. Existing revisions remain valid without files.
CREATE TABLE portfolio_snapshot_files (
 snapshot_id uuid PRIMARY KEY REFERENCES portfolio_snapshots(id) ON DELETE RESTRICT,
 name text NOT NULL CHECK(length(name) BETWEEN 1 AND 200 AND lower(right(name,5))='.xlsx'),
 storage_key text NOT NULL UNIQUE CHECK(storage_key='workbooks/'||snapshot_id::text||'.xlsx'),
 size_bytes integer NOT NULL CHECK(size_bytes BETWEEN 1 AND 5242880),
 checksum text NOT NULL CHECK(checksum ~ '^[a-f0-9]{64}$'),
 scan_state text NOT NULL CHECK(scan_state IN ('clean','disabled'))
);
