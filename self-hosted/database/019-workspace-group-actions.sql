ALTER TABLE access_groups ADD COLUMN permissions jsonb;
ALTER TABLE access_groups ADD CONSTRAINT access_groups_permissions_object
  CHECK (permissions IS NULL OR jsonb_typeof(permissions) = 'object');
