-- A role can see projects linked to its user's PM or Sales master identity.
ALTER TABLE access_groups DROP CONSTRAINT IF EXISTS access_groups_data_scope_check;
ALTER TABLE access_groups ADD CONSTRAINT access_groups_data_scope_check
  CHECK (data_scope IN ('assigned','department','all','pm_sales'));

CREATE OR REPLACE FUNCTION rbac_project_access(actor_id uuid, project_id uuid, project_manager uuid, project_department uuid)
RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT EXISTS (
   SELECT 1 FROM users actor LEFT JOIN access_groups g ON g.id=actor.access_group_id
   WHERE actor.id=$1 AND actor.active AND (
     actor.role='admin' OR
     (g.id IS NOT NULL AND EXISTS(SELECT 1 FROM unnest(g.menus) m WHERE (g.permissions->m) ? 'read') AND (
       (g.pmo_authority='staff' AND EXISTS(SELECT 1 FROM project_members pm WHERE pm.project_id=$2 AND pm.user_id=actor.id)) OR
       (g.pmo_authority<>'staff' AND (
         g.data_scope='all' OR
         (g.data_scope='department' AND actor.master_unit_id=$4 AND EXISTS(SELECT 1 FROM master_units d WHERE d.id=actor.master_unit_id AND d.active)) OR
         (g.data_scope='assigned' AND ($3=actor.id OR EXISTS(SELECT 1 FROM project_members pm WHERE pm.project_id=$2 AND pm.user_id=actor.id))) OR
         (g.data_scope='pm_sales' AND EXISTS(
           SELECT 1 FROM projects project
           LEFT JOIN master_entries pm ON pm.kind='pm' AND pm.id=project.master_pm_id
           LEFT JOIN master_entries sales ON sales.kind='sales' AND sales.id=project.master_sales_id
           WHERE project.id=$2 AND (
             pm.user_id=actor.id OR sales.user_id=actor.id OR
             (project.master_pm_id IS NULL AND NOT project.pm_unassigned AND project.manager_id=actor.id)
           )
         ))
       ))
     ))
   )
 )
$$;
