-- Preserve configured production scopes despite the legacy 031 migration.
-- 030a captures scopes + optimistic version in this same transaction.
UPDATE access_groups g
SET data_scope = saved.data_scope,
    version = saved.version
FROM _rbac_scope_before_031 saved
WHERE g.id = saved.id
  AND g.data_scope IS DISTINCT FROM saved.data_scope;

ALTER TABLE access_groups DROP CONSTRAINT IF EXISTS access_groups_data_scope_check;
ALTER TABLE access_groups ADD CONSTRAINT access_groups_data_scope_check
  CHECK (data_scope IN ('assigned','department','all','pm_sales','assigned_pm_sales'));

-- Menu permissions remain independent of project data visibility.
-- Hybrid is union(member assignment, mapped PM/Sales); no broad department grant.
CREATE OR REPLACE FUNCTION rbac_project_access(actor_id uuid, project_id uuid, project_manager uuid, project_department uuid)
RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT EXISTS (
   SELECT 1 FROM users actor LEFT JOIN access_groups g ON g.id=actor.access_group_id
   WHERE actor.id=$1 AND actor.active AND (
     actor.role='admin' OR
     (g.id IS NOT NULL AND EXISTS(SELECT 1 FROM unnest(g.menus) m WHERE (g.permissions->m) ? 'read') AND (
       g.data_scope='all' OR
       (g.data_scope='department' AND actor.master_unit_id=$4 AND EXISTS(SELECT 1 FROM master_units d WHERE d.id=actor.master_unit_id AND d.active)) OR
       (g.data_scope IN ('assigned','assigned_pm_sales') AND (
         EXISTS(SELECT 1 FROM project_members member WHERE member.project_id=$2 AND member.user_id=actor.id) OR
         (g.pmo_authority<>'staff' AND $3=actor.id)
       )) OR
       (g.data_scope IN ('pm_sales','assigned_pm_sales') AND EXISTS(
         SELECT 1 FROM projects project
         LEFT JOIN master_entries pm ON pm.kind='pm' AND pm.id=project.master_pm_id
         LEFT JOIN master_entries sales ON sales.kind='sales' AND sales.id=project.master_sales_id
         WHERE project.id=$2 AND (
           pm.user_id=actor.id OR sales.user_id=actor.id OR
           (project.master_pm_id IS NULL AND NOT project.pm_unassigned AND project.manager_id=actor.id)
         )
       ))
     ))
   )
 )
$$;

-- Opt in only the built-in PMO staff group, leaving other units/scopes intact.
UPDATE access_groups g
SET data_scope='assigned_pm_sales', version=version+1
FROM master_units d
WHERE d.id=g.master_unit_id
  AND lower(btrim(d.code))='pmo'
  AND lower(btrim(g.name))='staff pmo'
  AND g.pmo_authority='staff'
  AND g.data_scope IS DISTINCT FROM 'assigned_pm_sales';
