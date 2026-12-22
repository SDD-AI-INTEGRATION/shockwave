UPDATE access_groups
SET menus = CASE WHEN 'projects' = ANY(menus) THEN menus ELSE array_append(menus, 'projects') END,
    permissions = jsonb_set(
      coalesce(permissions, '{}'::jsonb),
      '{projects}',
      jsonb_build_array('read', 'update'),
      true
    ),
    version = version + 1
WHERE pmo_authority = 'staff'
  AND lower(name) = 'staff pmo';
