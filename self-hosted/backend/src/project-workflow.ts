import {ConflictException} from '@nestjs/common';
import type {Pool,PoolClient} from 'pg';
import {audit,visibleProjects} from './db.js';
import type {User} from './security.js';

export type WorkflowScope={constrained:boolean;projectIds:string[];version:number};

// Same lock as screened workbook publication. Acquire before project/meeting
// or document row locks; master-data writers acquire their master lock first.
export async function lockWorkflowScope(c:PoolClient){
  await c.query('SELECT pg_advisory_xact_lock(736492032)');
}

export async function workflowScope(db:Pool|PoolClient,user:User):Promise<WorkflowScope>{
  // One statement reads the publication pointer, membership and existing ACL.
  // An empty constrained result must never fall back to every visible project.
  const {rows:[scope]}=await db.query<{snapshot_id:string|null;version:number|null;ids:string[]}>(`
    SELECT s.snapshot_id,s.version,coalesce((
      SELECT jsonb_agg(selected.id ORDER BY CASE WHEN s.snapshot_id IS NULL THEN selected.created_at END DESC,selected.ordinal,selected.name,selected.id)
      FROM (SELECT p.id,p.name,p.created_at,coalesce(m.ordinal,0) AS ordinal FROM projects p
        LEFT JOIN project_workflow_scope_members m ON m.snapshot_id=s.snapshot_id AND m.project_id=p.id
        WHERE ${visibleProjects} AND (s.snapshot_id IS NULL OR m.project_id IS NOT NULL)) selected
    ),'[]'::jsonb) AS ids
    FROM (SELECT (SELECT snapshot_id FROM project_workflow_scope WHERE singleton) AS snapshot_id,
                 (SELECT version FROM project_workflow_scope WHERE singleton) AS version) s`,[user.role,user.id]);
  return {constrained:scope.snapshot_id!==null,projectIds:scope.ids,version:scope.version??0};
}

// Read validation. Mutating callers hold lockWorkflowScope for their entire
// transaction and still enforce projectAccess independently for historical ACL.
export async function assertWorkflowProject(db:Pool|PoolClient,user:User,id:string){
  const scope=await workflowScope(db,user);
  if(!scope.projectIds.includes(id))throw new ConflictException('Proyek tidak lagi ada dalam daftar aktif modul. Muat ulang pilihan proyek.');
}

export async function replaceWorkflowScope(c:PoolClient,user:User,snapshotId:string,preserveExisting=false){
  await lockWorkflowScope(c);
  if((await c.query('SELECT 1 FROM portfolio_snapshot_rows WHERE snapshot_id=$1 AND project_id IS NULL LIMIT 1',[snapshotId])).rowCount)
    throw new ConflictException('Integrasi modul memerlukan relasi UUID lengkap.');
  await c.query(`INSERT INTO project_workflow_scope_members(snapshot_id,project_id,ordinal)
    SELECT snapshot_id,project_id,min(source_row) FROM portfolio_snapshot_rows WHERE snapshot_id=$1
    GROUP BY snapshot_id,project_id ON CONFLICT(snapshot_id,project_id) DO NOTHING`,[snapshotId]);
  if(preserveExisting)await c.query(`INSERT INTO project_workflow_scope_members(snapshot_id,project_id,ordinal)
    SELECT $1,p.id,coalesce((SELECT max(ordinal) FROM project_workflow_scope_members WHERE snapshot_id=$1),0)+row_number() OVER (ORDER BY p.id)::int
    FROM projects p LEFT JOIN project_workflow_scope s ON s.singleton
    LEFT JOIN project_workflow_scope_members previous ON previous.snapshot_id=s.snapshot_id AND previous.project_id=p.id
    WHERE p.archived_at IS NULL AND (s.snapshot_id IS NULL OR previous.project_id IS NOT NULL)
    ON CONFLICT(snapshot_id,project_id) DO NOTHING`,[snapshotId]);
  await c.query(`INSERT INTO project_workflow_scope(singleton,snapshot_id,version,needs_sync) VALUES(true,$1,1,false)
    ON CONFLICT(singleton) DO UPDATE SET snapshot_id=EXCLUDED.snapshot_id,version=project_workflow_scope.version+1,needs_sync=false`,[snapshotId]);
  await audit(c,user,'project.workflow.published',snapshotId);
}

// Native creation/nonreplacement import appends to the integrated scope without
// adding synthetic rows to an immutable uploaded workbook.
export async function appendWorkflowProjects(c:PoolClient,user:User,ids:string[]){
  await lockWorkflowScope(c);
  if(!ids.length)return false;
  const result=await c.query(`INSERT INTO project_workflow_scope_members(snapshot_id,project_id,ordinal)
    SELECT s.snapshot_id,added.id,coalesce((SELECT max(ordinal) FROM project_workflow_scope_members WHERE snapshot_id=s.snapshot_id),0)+added.position::integer
    FROM project_workflow_scope s CROSS JOIN unnest($1::uuid[]) WITH ORDINALITY AS added(id,position)
    WHERE s.singleton ON CONFLICT(snapshot_id,project_id) DO NOTHING RETURNING project_id`,[[...new Set(ids)]]);
  if(!result.rowCount)return false;
  await c.query('UPDATE project_workflow_scope SET version=version+1 WHERE singleton');
  for(const row of result.rows)await audit(c,user,'project.workflow.added',row.project_id);
  return true;
}

export async function touchWorkflowScope(c:PoolClient,ids:string[]){
  await lockWorkflowScope(c);
  await c.query(`UPDATE project_workflow_scope s SET version=version+1 WHERE singleton
    AND EXISTS(SELECT 1 FROM project_workflow_scope_members m WHERE m.snapshot_id=s.snapshot_id AND m.project_id=ANY($1::uuid[]))`,[ids]);
}
