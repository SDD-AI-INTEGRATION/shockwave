-- Deny project access for unassigned accounts, including internal scope queries.
CREATE OR REPLACE FUNCTION rbac_project_access(actor_id uuid, project_id uuid, project_manager uuid, project_department uuid)
RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT EXISTS (
   SELECT 1 FROM users actor LEFT JOIN access_groups g ON g.id=actor.access_group_id
   WHERE actor.id=$1 AND actor.active AND (
     actor.role='admin' OR
     (g.id IS NOT NULL AND cardinality(g.menus)>0) AND (
       coalesce(g.data_scope,'assigned')='all' OR
       (g.data_scope='department' AND actor.master_unit_id=$4 AND EXISTS(
         SELECT 1 FROM master_units d WHERE d.id=actor.master_unit_id AND d.active
       )) OR
       (coalesce(g.data_scope,'assigned')='assigned' AND
        ($3=actor.id OR EXISTS(SELECT 1 FROM project_members pm WHERE pm.project_id=$2 AND pm.user_id=actor.id)))
     )
   )
 )
$$;
