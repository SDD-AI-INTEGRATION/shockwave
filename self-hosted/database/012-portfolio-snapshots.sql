-- Additive reporting tables. No seed or operational project/termin mutation.
CREATE TABLE portfolio_snapshots (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 year integer NOT NULL CHECK(year BETWEEN 2000 AND 2099),
 month integer NOT NULL CHECK(month BETWEEN 1 AND 12),
 revision integer NOT NULL CHECK(revision>0),
 created_by uuid REFERENCES users(id) ON DELETE SET NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(year,month,revision)
);
CREATE TABLE portfolio_snapshot_rows (
 snapshot_id uuid NOT NULL REFERENCES portfolio_snapshots(id) ON DELETE RESTRICT,
 source_row integer NOT NULL CHECK(source_row BETWEEN 2 AND 1048576),
 project_code text NOT NULL CHECK(length(btrim(project_code)) BETWEEN 1 AND 200),
 project_id uuid REFERENCES projects(id) ON DELETE SET NULL,
 source_values jsonb NOT NULL CHECK(jsonb_typeof(source_values)='array' AND jsonb_array_length(source_values)=32),
 contract_amount numeric(18,0),
 actual_amount numeric(18,0),
 monthly_amounts numeric(18,0)[] NOT NULL CHECK(array_ndims(monthly_amounts)=1 AND array_lower(monthly_amounts,1)=1 AND cardinality(monthly_amounts)=12),
 PRIMARY KEY(snapshot_id,source_row)
);
CREATE UNIQUE INDEX portfolio_snapshot_code_unique ON portfolio_snapshot_rows(snapshot_id,lower(btrim(project_code)));
CREATE INDEX portfolio_snapshot_project_idx ON portfolio_snapshot_rows(project_id);
