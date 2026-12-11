import type {PoolClient} from 'pg';
import {syncWorkflowMeetings} from './meeting-project-sync.js';
import type {User} from './security.js';

// Runs inside the migration transaction, after the workflow lock and additive
// tables are ready. No request handler or GET mutates meeting membership.
export async function initializeWorkflowScope(c:PoolClient){
  const {rows:[scope]}=await c.query<{snapshot_id:string;created_by:string|null}>(`SELECT w.snapshot_id,s.created_by
    FROM project_workflow_scope w JOIN portfolio_snapshots s ON s.id=w.snapshot_id WHERE w.singleton AND w.needs_sync FOR UPDATE OF w`);
  if(!scope)return;
  const {rows:[actor]}=await c.query<User>('SELECT id,email,name,role FROM users WHERE id=$1',[scope.created_by]);
  await syncWorkflowMeetings(c,actor??null);
  await c.query('UPDATE project_workflow_scope SET needs_sync=false WHERE singleton');
  await c.query("INSERT INTO audit_logs(user_id,action,resource_id) VALUES($1,'project.workflow.initialized',$2)",[actor?.id??null,scope.snapshot_id]);
}
