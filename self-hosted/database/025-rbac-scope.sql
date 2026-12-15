-- RBAC metadata only; do not alter project or dashboard business data.
ALTER TABLE access_groups ADD COLUMN data_scope text NOT NULL DEFAULT 'assigned'
  CHECK (data_scope IN ('assigned','department','all'));
UPDATE access_groups SET data_scope='all' WHERE lower(name)='manager pmo' AND permissions IS NOT NULL;
UPDATE access_groups SET data_scope='department' WHERE lower(name) IN ('manager slg','manager opr','manager mpp') AND permissions IS NOT NULL;
UPDATE access_groups g SET permissions=g.permissions||coalesce((
  SELECT jsonb_object_agg(m,CASE WHEN g.can_edit AND m<>'portfolio' THEN '["read","create","update","delete"]'::jsonb ELSE '["read"]'::jsonb END)
  FROM unnest(g.menus) m WHERE m IN ('documents','finance','changes','actions','approvals','portfolio') AND NOT (g.permissions ? m)
),'{}'::jsonb) WHERE g.permissions IS NOT NULL;
INSERT INTO access_groups(id,name,menus,can_edit,can_approve,permissions,data_scope)
VALUES('5eb6e5ba-d2f4-45b9-95b5-cb7666e61247','Administrator PMO',ARRAY['dashboard','projects','meetings','assignments','risks','operations','mom','bast','closure','assistant','finance'],
 true,false,'{"dashboard":["read"],"projects":["read","create","update"],"meetings":["read","create","update","delete"],"assignments":["read","create","update","delete"],"risks":["read","create","update","delete"],"operations":["read","create","update"],"mom":["read","create","update","delete"],"bast":["read","create","update"],"closure":["read","create","update"],"assistant":["read"],"finance":["read"]}'::jsonb,'all');
-- Explicit department scope is based on project owner department, never a display label.
CREATE FUNCTION rbac_project_access(actor_id uuid, project_id uuid, project_manager uuid, project_department uuid)
RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT EXISTS (
   SELECT 1 FROM users actor LEFT JOIN access_groups g ON g.id=actor.access_group_id
   WHERE actor.id=$1 AND actor.active AND (
     actor.role='admin' OR
     (g.id IS NULL OR cardinality(g.menus)>0) AND (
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
