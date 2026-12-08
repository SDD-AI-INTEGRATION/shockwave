-- Additive master directory. Account linkage is metadata, never an access grant.
CREATE TABLE master_units (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 500),
  code text NOT NULL CHECK (length(btrim(code)) BETWEEN 1 AND 40),
  active boolean NOT NULL DEFAULT true
);
CREATE UNIQUE INDEX master_units_name_unique ON master_units(lower(btrim(name)));
CREATE UNIQUE INDEX master_units_code_unique ON master_units(lower(btrim(code)));
ALTER TABLE users ADD COLUMN master_unit_id uuid REFERENCES master_units(id) ON DELETE RESTRICT;
CREATE TABLE master_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL CHECK (kind IN ('pm','sales','customer')),
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 500),
  code text NOT NULL DEFAULT '' CHECK (length(code)<=40),
  short_name text NOT NULL DEFAULT '' CHECK (length(short_name)<=100),
  user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  unit_id uuid REFERENCES master_units(id) ON DELETE RESTRICT,
  active boolean NOT NULL DEFAULT true,
  CHECK ((kind='customer' AND length(btrim(code))>0 AND user_id IS NULL AND unit_id IS NULL)
      OR (kind IN ('pm','sales') AND code='' AND short_name='' AND (user_id IS NULL OR unit_id IS NULL)))
);
CREATE UNIQUE INDEX master_entries_code_unique ON master_entries(kind,lower(btrim(code))) WHERE code<>'';
CREATE UNIQUE INDEX master_entries_user_unique ON master_entries(kind,user_id) WHERE user_id IS NOT NULL;
CREATE UNIQUE INDEX master_entries_unlinked_name_unique ON master_entries(kind,lower(btrim(name))) WHERE user_id IS NULL;
CREATE INDEX master_entries_unit_idx ON master_entries(unit_id);
CREATE INDEX users_master_unit_idx ON users(master_unit_id);
