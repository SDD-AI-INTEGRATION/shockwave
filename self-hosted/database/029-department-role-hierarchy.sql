-- Map each legacy role to the single department of its existing members.
DO $$
BEGIN
 IF EXISTS (
   SELECT 1 FROM access_groups g JOIN users u ON u.access_group_id=g.id
   WHERE g.master_unit_id IS NULL
   GROUP BY g.id HAVING count(DISTINCT u.master_unit_id)<>1 OR count(*) FILTER (WHERE u.master_unit_id IS NULL)>0
 ) THEN RAISE EXCEPTION 'Legacy role memiliki anggota dari beberapa Department; periksa pemetaan sebelum migrasi.'; END IF;
END $$;
UPDATE access_groups g SET master_unit_id=(
 SELECT DISTINCT u.master_unit_id FROM users u WHERE u.access_group_id=g.id LIMIT 1
) WHERE g.master_unit_id IS NULL;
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
