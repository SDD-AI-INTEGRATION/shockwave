-- G5.5: explicit active workbook publication, independent of cutoff history.
-- Existing snapshots remain unchanged. The newest pre-upgrade upload is the
-- compatibility baseline; a fresh database has no active publication.
CREATE TABLE portfolio_active_publication (
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
 snapshot_id uuid NOT NULL REFERENCES portfolio_snapshots(id) ON DELETE RESTRICT
);
INSERT INTO portfolio_active_publication(singleton,snapshot_id)
 SELECT true,id FROM portfolio_snapshots
 ORDER BY created_at DESC,year DESC,month DESC,revision DESC,id DESC LIMIT 1;

-- Preserve the original 32 source cells and optional v133 suffix separately.
-- Old rows retain exactly their original source values and an empty suffix.
ALTER TABLE portfolio_snapshot_rows
 ADD COLUMN source_extra_values jsonb NOT NULL DEFAULT '[]'::jsonb
 CHECK(jsonb_typeof(source_extra_values)='array' AND jsonb_array_length(source_extra_values)<=2);
