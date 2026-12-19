-- RBAC metadata only. Existing project owners/members and user assignments are not rewritten.
ALTER TABLE access_groups ADD COLUMN pmo_authority text NOT NULL DEFAULT 'none'
  CHECK (pmo_authority IN ('none','staff','manager'));
-- Bootstrap once from the already deployed v140 policy. Renaming a group later has no effect.
UPDATE access_groups SET pmo_authority='staff',data_scope='assigned' WHERE lower(trim(name))='staff pmo';
UPDATE access_groups SET pmo_authority='manager' WHERE lower(trim(name))='manager pmo' AND data_scope='all';
ALTER TABLE access_groups ADD CONSTRAINT staff_pmo_assigned_scope CHECK(pmo_authority<>'staff' OR data_scope='assigned');
CREATE FUNCTION rbac_explicit_permissions(selected text[], editable boolean)
RETURNS jsonb LANGUAGE sql IMMUTABLE AS $$
 SELECT coalesce(jsonb_object_agg(m,CASE
   WHEN NOT editable OR m IN ('dashboard','assistant','portfolio') THEN '["read"]'::jsonb
   WHEN m='operations' THEN '["read","create","update"]'::jsonb
   ELSE '["read","create","update","delete"]'::jsonb END),'{}'::jsonb)
 FROM unnest(selected) m
$$;
-- The old UI exposed Dashboard to legacy project readers. Make that existing
-- compatibility grant explicit before removing the runtime fallback.
UPDATE access_groups SET menus=array_append(menus,'dashboard')
 WHERE permissions IS NULL AND 'projects'=ANY(menus) AND NOT('dashboard'=ANY(menus));
UPDATE access_groups SET permissions=rbac_explicit_permissions(menus,can_edit) WHERE permissions IS NULL;
CREATE FUNCTION rbac_reconcile_permissions(prior jsonb, old_menus text[], selected text[], editable boolean)
RETURNS jsonb LANGUAGE sql IMMUTABLE AS $$
 SELECT coalesce(jsonb_object_agg(m,CASE
   WHEN NOT editable THEN CASE WHEN NOT(m=ANY(old_menus)) OR (prior->m) ? 'read' THEN '["read"]'::jsonb ELSE '[]'::jsonb END
   WHEN m=ANY(old_menus) THEN coalesce(prior->m,'[]'::jsonb)
   ELSE rbac_explicit_permissions(ARRAY[m],editable)->m END),'{}'::jsonb)
 FROM unnest(selected) m
$$;
-- Old integrations that create groups without a matrix remain supported at
-- the write boundary, not via a permissive authorization fallback.
CREATE FUNCTION rbac_normalize_group() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.permissions IS NULL THEN
   IF TG_OP='INSERT' THEN
     IF 'projects'=ANY(NEW.menus) AND NOT('dashboard'=ANY(NEW.menus)) THEN NEW.menus=array_append(NEW.menus,'dashboard'); END IF;
     NEW.permissions=rbac_explicit_permissions(NEW.menus,NEW.can_edit);
   ELSE
     NEW.permissions=rbac_reconcile_permissions(OLD.permissions,OLD.menus,NEW.menus,NEW.can_edit);
   END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER rbac_normalize_group_before_write BEFORE INSERT OR UPDATE ON access_groups
 FOR EACH ROW EXECUTE FUNCTION rbac_normalize_group();
ALTER TABLE access_groups ALTER COLUMN permissions SET NOT NULL;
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
         (g.data_scope='assigned' AND ($3=actor.id OR EXISTS(SELECT 1 FROM project_members pm WHERE pm.project_id=$2 AND pm.user_id=actor.id)))
       ))
     ))
   )
 )
$$;
