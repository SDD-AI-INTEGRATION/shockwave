-- Map each legacy role to the single department of its existing members.
DO $$
BEGIN
 IF EXISTS (
   SELECT 1 FROM access_groups g JOIN users u ON u.access_group_id=g.id
   WHERE g.master_unit_id IS NULL
   GROUP BY g.id HAVING count(DISTINCT u.master_unit_id)<>1 OR count(*) FILTER (WHERE u.master_unit_id IS NULL)>0
 ) THEN RAISE EXCEPTION 'Legacy role memiliki anggota dari beberapa Department; periksa pemetaan sebelum migrasi.'; END IF;
END $$;
-- The built-in PMO roles have no members on a fresh installation. Give them
-- the PMO Department before enforcing a Department on every role.
INSERT INTO master_units(name,code)
SELECT 'PMO','PMO'
WHERE EXISTS (
 SELECT 1 FROM access_groups g WHERE lower(btrim(g.name)) IN ('staff pmo','manajer pmo','administrator pmo')
 AND g.master_unit_id IS NULL AND NOT EXISTS(SELECT 1 FROM users u WHERE u.access_group_id=g.id)
) AND NOT EXISTS(SELECT 1 FROM master_units WHERE lower(btrim(code))='pmo');
UPDATE access_groups g SET master_unit_id=(
 SELECT DISTINCT u.master_unit_id FROM users u WHERE u.access_group_id=g.id LIMIT 1
) WHERE g.master_unit_id IS NULL AND EXISTS(SELECT 1 FROM users u WHERE u.access_group_id=g.id);
UPDATE access_groups g SET master_unit_id=(SELECT id FROM master_units WHERE lower(btrim(code))='pmo')
WHERE g.master_unit_id IS NULL AND lower(btrim(g.name)) IN ('staff pmo','manajer pmo','administrator pmo')
 AND NOT EXISTS(SELECT 1 FROM users u WHERE u.access_group_id=g.id);
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM access_groups WHERE master_unit_id IS NULL) THEN
  RAISE EXCEPTION 'Role tanpa anggota memerlukan pemetaan Department sebelum migrasi.';
 END IF;
END $$;
ALTER TABLE access_groups ALTER COLUMN master_unit_id SET NOT NULL;

CREATE OR REPLACE FUNCTION rbac_validate_user_department() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE group_department uuid;
BEGIN
 IF NEW.role<>'admin' AND (NEW.master_unit_id IS NULL OR NEW.access_group_id IS NULL) THEN
   RAISE EXCEPTION 'Pengguna harus memiliki Department dan role akses.' USING ERRCODE='23514';
 END IF;
 IF NEW.access_group_id IS NOT NULL THEN
   SELECT master_unit_id INTO group_department FROM access_groups WHERE id=NEW.access_group_id;
   IF NEW.master_unit_id IS DISTINCT FROM group_department THEN
     RAISE EXCEPTION 'Role akses harus sesuai dengan Department pengguna.' USING ERRCODE='23514';
   END IF;
 END IF;
 RETURN NEW;
END $$;
DROP TRIGGER rbac_user_department_before_write ON users;
CREATE TRIGGER rbac_user_department_before_write BEFORE INSERT OR UPDATE OF role,access_group_id,master_unit_id ON users
 FOR EACH ROW EXECUTE FUNCTION rbac_validate_user_department();
