import {ConflictException,ForbiddenException} from '@nestjs/common';
import type {Pool,PoolClient} from 'pg';
import {createHash} from 'node:crypto';
import {z} from 'zod';
import {audit,visibleProjects} from './db.js';
import {projectAccess} from './access.js';
import {mayUse} from './menu-access.js';
import type {User} from './security.js';

const text=z.string().max(16000).refine(s=>!s.includes('\u0000'),'Keterangan tidak valid.');
const baseline=z.object({lastWeek:text,currentWeek:text}).strict();
export const weeklyNotesInput=z.object({
  lastWeek:text.optional(),currentWeek:text.optional(),weeklyBaseline:baseline,
}).strict();
type WeeklyNotes=z.infer<typeof baseline>;
type Input=z.infer<typeof weeklyNotesInput>;
export const mayReadWeeklyNotes=(user:User)=>mayUse(user.access_group,'projects')&&mayUse(user.access_group,'finance');

// Active publication takes priority for linked projects. Projects outside
// the active workbook (or databases with no active publication) retain the
// newest linked historical source rather than losing their existing notes.
 // Until a user edits it, the original source stays read-only.
// Explicit empty strings are meaningful and never fall back to an old workbook.
export const weeklyNotesJoins=`
  LEFT JOIN project_weekly_notes wn ON wn.project_id=p.id
  LEFT JOIN LATERAL (
    SELECT regexp_replace(coalesce(r.source_values->>31,''),'^[[:space:]]+|[[:space:]]+$','','g') AS legacy,
      r.source_values||r.source_extra_values AS source_values
    FROM portfolio_snapshot_rows r JOIN portfolio_snapshots s ON s.id=r.snapshot_id
    LEFT JOIN portfolio_active_publication a ON a.snapshot_id=s.id
    WHERE r.project_id=p.id AND wn.project_id IS NULL
    ORDER BY (a.snapshot_id IS NOT NULL) DESC,s.created_at DESC,s.revision DESC,s.id DESC,r.source_row LIMIT 1
  ) ws ON true`;
const sourceText=(sql:string)=>`CASE WHEN (${sql}) IN ('—','–','-') THEN '' ELSE (${sql}) END`;
const clean=(index:number)=>sourceText(`regexp_replace(coalesce(ws.source_values->>${index},''),'^[[:space:]]+|[[:space:]]+$','','g')`);
export const weeklyNotesSelect=`jsonb_build_object(
  'lastWeek',coalesce(wn.last_week,CASE WHEN jsonb_array_length(ws.source_values)>32 THEN ${clean(31)} ELSE '' END),
  'currentWeek',coalesce(wn.current_week,CASE WHEN jsonb_array_length(ws.source_values)>32 THEN ${clean(32)} ELSE ${sourceText("coalesce(ws.legacy,'')")} END)
)`;

export async function readWeeklyNotes(c:PoolClient,id:string):Promise<WeeklyNotes>{
  const {rows:[r]}=await c.query<{weekly_notes:WeeklyNotes}>(`SELECT ${weeklyNotesSelect} AS weekly_notes FROM projects p ${weeklyNotesJoins} WHERE p.id=$1`,[id]);
  if(!r)throw new ForbiddenException('Proyek tidak dapat diakses.');
  return r.weekly_notes;
}

// Serialize with workbook publication so a baseline from the source cannot
// race a new import. Lock the operational project, then recheck existing ACL.
export async function updateWeeklyNotes(c:PoolClient,user:User,id:string,input:Input){
  await projectAccess(c,user,id);
  await c.query('SELECT pg_advisory_xact_lock(736492032)');
  await c.query('SELECT id FROM projects WHERE id=$1 FOR UPDATE',[id]);
  await projectAccess(c,user,id);
  const current=await readWeeklyNotes(c,id);
  const next={...current};
  for(const field of ['lastWeek','currentWeek'] as const){
    const incoming=input[field];
    if(incoming===undefined||incoming===input.weeklyBaseline[field])continue;
    if(current[field]!==input.weeklyBaseline[field])throw new ConflictException('Keterangan mingguan sudah berubah. Muat ulang proyek sebelum menyimpan.');
    next[field]=incoming.trim();
  }
  if(next.lastWeek===current.lastWeek&&next.currentWeek===current.currentWeek)return current;
  await saveWeeklyNotes(c,user,id,next);
  return next;
}
export async function saveWeeklyNotes(c:PoolClient,user:User,id:string,notes:WeeklyNotes,action:'project.weekly-notes.updated'|'project.weekly-notes.rolled-over'='project.weekly-notes.updated'){
  await c.query(`INSERT INTO project_weekly_notes(project_id,last_week,current_week,updated_by)
    VALUES($1,$2,$3,$4) ON CONFLICT(project_id) DO UPDATE SET
    last_week=EXCLUDED.last_week,current_week=EXCLUDED.current_week,updated_by=EXCLUDED.updated_by,updated_at=now()`,
    [id,notes.lastWeek,notes.currentWeek,user.id]);
  await audit(c,user,action,id);
}

export const rolloverInput=z.object({token:z.string().regex(/^[a-f0-9]{64}$/)}).strict();
type Candidate={id:string;manager_id:string;weekly_notes:WeeklyNotes};

// Same scope and source as the operational list; UI filters and selected
// historical periods have no influence. PostgreSQL UUID ordering is stable.
async function rolloverCandidates(db:Pool|PoolClient,user:User,lock=false){
  const {rows}=await db.query<Candidate>(`SELECT p.id,p.manager_id,${weeklyNotesSelect} AS weekly_notes
    FROM projects p ${weeklyNotesJoins} WHERE ${visibleProjects}
    ORDER BY p.id${lock?' FOR UPDATE OF p':''}`,[user.role,user.id]);
  return rows.filter(row=>Boolean(row.weekly_notes.currentWeek.trim()));
}
function impact(user:User,rows:Candidate[]){
  const token=createHash('sha256').update(JSON.stringify([user.id,rows.map(({id,weekly_notes:n})=>[id,n.lastWeek,n.currentWeek])])).digest('hex');
  return {count:rows.length,replaced:rows.filter(row=>Boolean(row.weekly_notes.lastWeek.trim())).length,token};
}
export async function previewWeeklyRollover(db:Pool,user:User){
  return impact(user,await rolloverCandidates(db,user));
}
const changed=()=>new ConflictException('Keterangan atau cakupan proyek berubah. Tutup konfirmasi dan periksa ulang sebelum memindahkan.');
export async function applyWeeklyRollover(c:PoolClient,user:User,token:string){
  // Same lock and order as weekly edits and workbook publication.
  await c.query('SELECT pg_advisory_xact_lock(736492032)');
  const rows=await rolloverCandidates(c,user,true);
  if(impact(user,rows).token!==token)throw changed();
  // Lock any membership that gives this caller access until commit, so a
  // concurrent membership removal cannot authorize a stale bulk write.
  if(user.role!=='admin')for(const row of rows){
    if(user.access_group?.dataScope==='all'||user.access_group?.dataScope==='department'||user.access_group?.dataScope==='pm_sales'){
      await projectAccess(c,user,row.id);
      continue;
    }
    if(user.access_group?.dataScope==='assigned_pm_sales'){
      // Hold any explicit membership while rechecking mapped PM/Sales access.
      // If membership is absent, the verified mapped identity remains sufficient.
      await c.query('SELECT 1 FROM project_members WHERE project_id=$1 AND user_id=$2 FOR SHARE',[row.id,user.id]);
      await projectAccess(c,user,row.id);
      continue;
    }
    if(row.manager_id===user.id&&user.access_group?.pmoAuthority!=='staff')continue;
    const membership=await c.query('SELECT 1 FROM project_members WHERE project_id=$1 AND user_id=$2 FOR SHARE',[row.id,user.id]);
    if(!membership.rowCount)throw changed();
  }
  for(const row of rows){
    await saveWeeklyNotes(c,user,row.id,{lastWeek:row.weekly_notes.currentWeek,currentWeek:''},'project.weekly-notes.rolled-over');
  }
  return {count:rows.length};
}
