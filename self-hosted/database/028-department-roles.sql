-- Existing groups remain shared; newly created roles belong to one department.
ALTER TABLE access_groups ADD COLUMN master_unit_id uuid REFERENCES master_units(id) ON DELETE RESTRICT;
DROP INDEX access_groups_name_unique;
CREATE UNIQUE INDEX access_groups_shared_name_unique ON access_groups(lower(btrim(name))) WHERE master_unit_id IS NULL;
CREATE UNIQUE INDEX access_groups_department_name_unique ON access_groups(master_unit_id,lower(btrim(name))) WHERE master_unit_id IS NOT NULL;
CREATE INDEX access_groups_master_unit_idx ON access_groups(master_unit_id);

CREATE FUNCTION rbac_validate_user_department() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE group_department uuid;
BEGIN
 IF NEW.access_group_id IS NOT NULL THEN
   SELECT master_unit_id INTO group_department FROM access_groups WHERE id=NEW.access_group_id;
   IF group_department IS NOT NULL AND NEW.master_unit_id IS DISTINCT FROM group_department THEN
     RAISE EXCEPTION 'Role akses harus sesuai dengan Department pengguna.' USING ERRCODE='23514';
   END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER rbac_user_department_before_write BEFORE INSERT OR UPDATE OF access_group_id,master_unit_id ON users
 FOR EACH ROW EXECUTE FUNCTION rbac_validate_user_department();

CREATE FUNCTION rbac_validate_group_department() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.master_unit_id IS DISTINCT FROM OLD.master_unit_id AND EXISTS(
   SELECT 1 FROM users WHERE access_group_id=NEW.id AND master_unit_id IS DISTINCT FROM NEW.master_unit_id
 ) THEN
   RAISE EXCEPTION 'Pindahkan anggota sebelum mengubah Department role.' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER rbac_group_department_before_update BEFORE UPDATE OF master_unit_id ON access_groups
 FOR EACH ROW EXECUTE FUNCTION rbac_validate_group_department();
