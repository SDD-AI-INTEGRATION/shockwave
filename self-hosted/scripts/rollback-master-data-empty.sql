-- Optional rollback ONLY on an isolated database before any master data is in use.
-- Normal application rollback keeps additive tables and data intact.
BEGIN;
SELECT pg_advisory_xact_lock(736492018);
SELECT pg_advisory_xact_lock(736492031);
LOCK TABLE master_units, master_entries, users IN ACCESS EXCLUSIVE MODE;
DO $$
BEGIN
 IF EXISTS(SELECT 1 FROM master_units) OR EXISTS(SELECT 1 FROM master_entries)
    OR EXISTS(SELECT 1 FROM users WHERE master_unit_id IS NOT NULL) THEN
   RAISE EXCEPTION 'Master data exists; retain schema and roll back application only';
 END IF;
END $$;
ALTER TABLE users DROP COLUMN master_unit_id;
DROP TABLE master_entries;
DROP TABLE master_units;
DELETE FROM schema_migrations WHERE name='009-master-data.sql';
COMMIT;
