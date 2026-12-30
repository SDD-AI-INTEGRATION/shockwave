import 'dotenv/config';
import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
import { readdir } from 'node:fs/promises';
import { test } from 'node:test';
import { Pool } from 'pg';
import { migrate } from '../src/migrate.js';
import {applyHistoricalMigrations} from './migration-fixture.js';

const directory=new URL('../../database/',import.meta.url);
const oldFiles=['001-core.sql','002-prototype-features.sql','003-documents-and-administration.sql','004-governance-finance-insights.sql','005-workspace-parity.sql','006-workspace-documents.sql','007-sites-workspace.sql','008-logbook-quota.sql','008-upload-screening.sql','009-master-data.sql'];
const newFiles=['010-project-master-references.sql','011-corporate-targets.sql','012-portfolio-snapshots.sql','013-document-workflow.sql','014-bast-persistence.sql','015-portfolio-snapshot-files.sql','016-project-weekly-notes.sql','017-portfolio-publication.sql','018-project-workflow-scope.sql','019-workspace-group-actions.sql','020-project-portfolio-edits.sql','021-project-owner-department.sql','022-lesson-archive.sql','023-meeting-review-projects.sql','024-assignment-signatory.sql','025-rbac-scope.sql','026-rbac-default-deny.sql','027-rbac-explicit-authority.sql','028-assistant-intelligence.sql','028-department-roles.sql','029-department-role-hierarchy.sql','030-pm-sales-project-scope.sql','030a-rbac-preserve-scopes.sql','031-two-project-data-rules.sql','032-configurable-pmo-data-scope.sql','033-rbac-hybrid-pmo.sql','034-staff-pmo-project-edit.sql','035-document-identity.sql','036-default-document-identity.sql','037-document-numbering.sql','038-monitoring-project-risk.sql','039-workspace-image-quotas.sql'];

test('v122 populated legacy schema upgrade, atomic rollback, history and idempotency', {skip:!process.env.DATABASE_URL},async()=>{
  const db=new Pool({connectionString:process.env.DATABASE_URL});
  const schema='test_'+randomUUID().replaceAll('-','');
  const pool=new Pool({connectionString:process.env.DATABASE_URL,options:'-c search_path='+schema+',public'});
  try{
    await db.query('CREATE SCHEMA '+schema);
    await applyHistoricalMigrations(pool,oldFiles);
    const {rows:[department]}=await pool.query("INSERT INTO master_units(name,code) VALUES('PMO','PMO') RETURNING id");
    const {rows:[owner,member]}=await pool.query("INSERT INTO users(email,name,password_hash,role,access_group_id) VALUES ('owner@upgrade.test','Legacy owner','synthetic hash','pm',(SELECT id FROM access_groups WHERE name='Staff PMO')),('member@upgrade.test','Legacy member','synthetic hash','viewer',NULL) RETURNING id");
    await pool.query('UPDATE users SET master_unit_id=$1',[department.id]);
    const {rows:[project]}=await pool.query("INSERT INTO projects(code,name,customer,manager_id,start_date,end_date,sales_contact,progress) VALUES('RC-LEGACY','Legacy project','Legacy customer',$1,'2026-01-01','2027-01-01','Legacy sales',37) RETURNING id",[owner.id]);
    await pool.query('INSERT INTO project_members(project_id,user_id) VALUES($1,$2)',[project.id,member.id]);
    await pool.query("INSERT INTO progress_updates(project_id,progress,user_id) VALUES($1,37,$2)",[project.id,owner.id]);
    await pool.query("INSERT INTO audit_logs(user_id,action,resource_id) VALUES($1,'synthetic legacy event',$2)",[owner.id,project.id]);
    const docId=randomUUID(),lessonId=randomUUID(),issuedLegacyRisk=randomUUID(),legacyAssignment=randomUUID();
    const legacyLesson={version:3,updatedAt:'2026-06-01T00:00:00Z',title:'Legacy lesson'};
    await pool.query("INSERT INTO workspace_documents(kind,id,owner_id,project_id,data,version) VALUES('risk',$1,$2,$3,$4,7)",[docId,owner.id,project.id,JSON.stringify({projectId:project.id,fields:{number:'042/PR/PMO-SDD/VI/2026'},risks:[]})]);
    await pool.query("INSERT INTO lesson_documents(id,project_id,record) VALUES($1,$2,$3)",[lessonId,project.id,JSON.stringify(legacyLesson)]);
    await pool.query("INSERT INTO workspace_documents(kind,id,owner_id,project_id,data,version) VALUES('risk',$1,$2,$3,$4,1)",[issuedLegacyRisk,owner.id,project.id,JSON.stringify({projectId:project.id,fields:{number:'042/PR/PMO-SDD/VI/2026',issued:'true'},risks:[]})]);
    await pool.query("INSERT INTO issued_assignment_numbers(number,project_id,letter_id,logo) VALUES($1,$2,$3,'')",['LEGACY-PM',project.id,legacyAssignment]);
    const tables=['users','projects','project_members','progress_updates','audit_logs','access_groups','workspace_documents','lesson_documents'];
    const snapshot=async()=>Object.fromEntries(await Promise.all(tables.map(async name=>{
      const {rows}=await pool.query('SELECT to_jsonb(t) AS row FROM '+name+' t');
      return [name,rows.map(r=>r.row as Record<string,unknown>)];
    })));
    const ordered=(rows:Record<string,unknown>[])=>rows.map(r=>JSON.stringify(Object.fromEntries(Object.entries(r).sort(([a],[b])=>a.localeCompare(b))))).sort();
    const before=await snapshot();
    // Migration 039 intentionally backfills quota accounting, without mutating document content.
    const legacyQuotaBytes=new Map<string,number>((await pool.query("SELECT kind,id,greatest(attachment_bytes,octet_length(data::text)) AS bytes FROM workspace_documents WHERE kind IN ('mom','risk','assignment')")).rows.map(row=>[String(row.kind)+':'+String(row.id),Number(row.bytes)] as [string,number]));
    const applied=(await pool.query('SELECT name,applied_at FROM schema_migrations ORDER BY name')).rows;
    await pool.query('UPDATE lesson_documents SET record=$2 WHERE id=$1',[lessonId,JSON.stringify({...legacyLesson,version:'invalid'})]);
    await assert.rejects(migrate(pool));
    assert.deepEqual((await pool.query('SELECT name,applied_at FROM schema_migrations ORDER BY name')).rows,applied);
    assert.equal((await pool.query('SELECT count(*)::int AS n FROM master_units')).rows[0].n,1);
    assert.equal((await pool.query("SELECT to_regclass($1) AS name",[schema+'.portfolio_snapshot_files'])).rows[0].name,null);
    assert.equal((await pool.query("SELECT to_regclass($1) AS name",[schema+'.project_weekly_notes'])).rows[0].name,null);
    assert.equal((await pool.query("SELECT to_regclass($1) AS name",[schema+'.portfolio_active_publication'])).rows[0].name,null);
    await pool.query('UPDATE lesson_documents SET record=$2 WHERE id=$1',[lessonId,JSON.stringify(legacyLesson)]);
    await migrate(pool);
    const after=await snapshot();
    // Migration 025 intentionally seeds exactly one protected administrative
    // group; every pre-existing row must still retain its original values.
    const pmoGroupId='5eb6e5ba-d2f4-45b9-95b5-cb7666e61247';
    const addedGroups=after.access_groups.filter(row=>!before.access_groups.some(old=>old.id===row.id));
    assert.equal(addedGroups.length,1,'exactly one new built-in access group');
    assert.deepEqual(addedGroups[0],{
      master_unit_id:department.id,id:pmoGroupId,name:'Administrator PMO',version:1,can_edit:true,can_approve:false,data_scope:'all',pmo_authority:'none',
      menus:['dashboard','projects','meetings','assignments','risks','operations','mom','bast','closure','assistant','finance'],
      permissions:{dashboard:['read'],projects:['read','create','update'],meetings:['read','create','update','delete'],
        assignments:['read','create','update','delete'],risks:['read','create','update','delete'],
        operations:['read','create','update'],mom:['read','create','update','delete'],bast:['read','create','update'],
        closure:['read','create','update'],assistant:['read'],finance:['read']},
    });
    assert.ok(after.users.every(row=>row.access_group_id!==pmoGroupId),'no silent promotion of existing accounts');
    for(const name of tables){
      const preserved=name==='access_groups'?after[name].filter(row=>row.id!==pmoGroupId):after[name];
      assert.equal(preserved.length,before[name].length,name);
      const keys=Object.keys(before[name][0]).filter(key=>name!=='access_groups'||!['menus','version'].includes(key));
      const expected=name==='workspace_documents'?before[name].map(row=>{
        const bytes=legacyQuotaBytes.get(String(row.kind)+':'+String(row.id));
        return bytes===undefined?row:{...row,attachment_bytes:bytes};
      }):before[name];
      assert.deepEqual(ordered(preserved.map((row:Record<string,unknown>)=>Object.fromEntries(keys.map(key=>[key,row[key]])))),ordered(expected.map((row:Record<string,unknown>)=>Object.fromEntries(keys.map(key=>[key,row[key]])))),name);
    }
    for(const old of before.access_groups){
      const group=after.access_groups.find(row=>row.id===old.id)!;
      const menus=old.menus.includes('projects')&&!old.menus.includes('dashboard')?[...old.menus,'dashboard']:old.menus;
      assert.deepEqual(group.menus,menus);
      assert.equal(group.data_scope,old.name==='Staff PMO'?'assigned_pm_sales':'assigned');
      assert.equal(group.master_unit_id,department.id);
      assert.equal(group.pmo_authority,old.name==='Staff PMO'?'staff':'none');
      assert.deepEqual(group.permissions,Object.fromEntries(menus.map((menu:string)=>[menu,!old.can_edit||['dashboard','assistant','portfolio'].includes(menu)?['read']:menu==='operations'?['read','create','update']:menu==='projects'&&old.name==='Staff PMO'?['read','update']:['read','create','update','delete']])));
    }
    const versions=(await pool.query('SELECT name,applied_at FROM schema_migrations ORDER BY name')).rows;
    assert.deepEqual(versions.map(r=>r.name).sort(),[...oldFiles,...newFiles].sort());
    assert.deepEqual(versions.filter(r=>oldFiles.includes(r.name)),applied);
    assert.equal((await pool.query('SELECT count(*)::int AS n FROM portfolio_snapshot_files')).rows[0].n,0);
    assert.equal((await pool.query('SELECT count(*)::int AS n FROM project_weekly_notes')).rows[0].n,0);
    assert.equal((await pool.query('SELECT count(*)::int AS n FROM portfolio_active_publication')).rows[0].n,0);
    const expectedIdentity={companyName:'PT Swadharma Duta Data',companyAddress:'Jl. Dewi Sartika No. 262, Cawang, Kramat Jati, Jakarta Timur, DKI Jakarta 13630, Indonesia',companyEmail:'contact@swadharma.com',description:'Penyedia solusi dan layanan teknologi informasi.'};
    assert.deepEqual((await pool.query('SELECT singleton,identity FROM document_identity')).rows,[{singleton:true,identity:expectedIdentity}]);
    const risk=(await pool.query("SELECT version,event,content_hash FROM workspace_document_revisions WHERE kind='risk' AND document_id=$1",[docId])).rows[0];
    const payload=(await pool.query("SELECT data::text AS payload FROM workspace_documents WHERE kind='risk' AND id=$1",[docId])).rows[0].payload;
    assert.deepEqual(risk,{version:7,event:'baseline',content_hash:createHash('sha256').update(payload,'utf8').digest('hex')});
    assert.equal(String((await pool.query("SELECT last_number FROM risk_document_sequences WHERE year=2026")).rows[0].last_number),'42');
    // Migration tolerates historical duplicate numbers without rewriting
    // either document; the issued document owns the unique reservation.
    assert.deepEqual((await pool.query("SELECT kind,number,document_id FROM document_number_reservations ORDER BY kind")).rows,[
      {kind:'assignment',number:'LEGACY-PM',document_id:legacyAssignment},
      {kind:'risk',number:'042/PR/PMO-SDD/VI/2026',document_id:issuedLegacyRisk},
    ]);
    const reservations=(await pool.query("SELECT * FROM document_number_reservations ORDER BY kind")).rows;
    assert.equal((await pool.query("SELECT version FROM workspace_document_revisions WHERE kind='lesson-learned' AND document_id=$1",[lessonId])).rows[0].version,3);
    const bastId=randomUUID();
    await pool.query("INSERT INTO workspace_documents(kind,id,owner_id,project_id,data,version) VALUES('bast',$1,$2,$3,'{}',1)",[bastId,owner.id,project.id]);
    await pool.query("INSERT INTO workspace_document_revisions(kind,document_id,version,event,content_hash) VALUES('bast',$1,1,'saved',$2)",[bastId,'0'.repeat(64)]);
    const legacySnapshot=(await pool.query("INSERT INTO portfolio_snapshots(year,month,revision,created_by) VALUES(2026,6,1,$1) RETURNING *",[owner.id])).rows[0];
    const customIdentity={...expectedIdentity,companyName:'Custom QA company',companyEmail:''};
    await pool.query('UPDATE document_identity SET identity=$1 WHERE singleton=true',[JSON.stringify(customIdentity)]);
    const persisted=await snapshot();
    await migrate(pool);
    assert.deepEqual((await pool.query('SELECT * FROM portfolio_snapshots WHERE id=$1',[legacySnapshot.id])).rows[0],legacySnapshot);
    assert.equal((await pool.query('SELECT count(*)::int AS n FROM portfolio_snapshot_files WHERE snapshot_id=$1',[legacySnapshot.id])).rows[0].n,0);
    assert.deepEqual((await pool.query('SELECT singleton,identity FROM document_identity')).rows,[{singleton:true,identity:customIdentity}]);
    assert.deepEqual((await pool.query("SELECT * FROM document_number_reservations ORDER BY kind")).rows,reservations);
    const rerun=await snapshot();
    for(const name of tables)assert.deepEqual(ordered(rerun[name]),ordered(persisted[name]),name);
    assert.deepEqual((await pool.query('SELECT name,applied_at FROM schema_migrations ORDER BY name')).rows,versions);
    assert.deepEqual((await readdir(directory)).filter(n=>/^\d+.*\.sql$/.test(n)).sort(),[...oldFiles,...newFiles].sort());
  }finally{await pool.end();await db.query('DROP SCHEMA IF EXISTS '+schema+' CASCADE');await db.end();}
});

test('G5.5 upgrade from populated migration 016 preserves cutoff rows and backfills one active publication',{skip:!process.env.DATABASE_URL},async()=>{
  const db=new Pool({connectionString:process.env.DATABASE_URL});
  const schema='test_'+randomUUID().replaceAll('-','');
  const pool=new Pool({connectionString:process.env.DATABASE_URL,options:'-c search_path='+schema+',public'});
  try{
    await db.query('CREATE SCHEMA '+schema);
    await applyHistoricalMigrations(pool,[...oldFiles,...newFiles.filter(name=>name<'017-')]);
    const {rows:[newerCutoff,newerUpload]}=await pool.query(`INSERT INTO portfolio_snapshots(year,month,revision,created_at) VALUES
      (2027,12,1,'2027-12-01T00:00:00Z'),(2027,6,1,'2027-12-02T00:00:00Z') RETURNING id`);
    const values=Array(32).fill(null);values[1]='LEGACY';values[2]='Legacy workbook';values[31]='Legacy note';
    for(const snapshot of [newerCutoff,newerUpload])await pool.query('INSERT INTO portfolio_snapshot_rows(snapshot_id,source_row,project_code,source_values,monthly_amounts) VALUES($1,2,$2,$3,ARRAY[NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL]::numeric[])',[snapshot.id,'LEGACY',JSON.stringify(values)]);
    const before=(await pool.query('SELECT * FROM portfolio_snapshot_rows ORDER BY snapshot_id')).rows;
    await migrate(pool);await migrate(pool);
    assert.deepEqual((await pool.query('SELECT snapshot_id FROM portfolio_active_publication')).rows,[{snapshot_id:newerUpload.id}]);
    const after=(await pool.query('SELECT * FROM portfolio_snapshot_rows ORDER BY snapshot_id')).rows;
    assert.deepEqual(after.map(({source_extra_values,...row})=>row),before);
    assert.ok(after.every(row=>Array.isArray(row.source_extra_values)&&!row.source_extra_values.length));
  }finally{await pool.end();await db.query('DROP SCHEMA IF EXISTS '+schema+' CASCADE');await db.end();}
});

test('migration 038 preserves legacy snapshot suffix and adds explicit Risk without weakening bounds',{skip:!process.env.DATABASE_URL},async()=>{
  const db=new Pool({connectionString:process.env.DATABASE_URL});
  const schema='test_'+randomUUID().replaceAll('-','');
  const pool=new Pool({connectionString:process.env.DATABASE_URL,options:'-c search_path='+schema+',public'});
  try{
    await db.query('CREATE SCHEMA '+schema);
    await applyHistoricalMigrations(pool,[...oldFiles,...newFiles.filter(name=>name<'038-')]);
    const {rows:[snapshot]}=await pool.query("INSERT INTO portfolio_snapshots(year,month,revision) VALUES(2026,12,1) RETURNING id");
    const values=Array(32).fill(null);values[1]='QA-RISK';values[2]='QA upgrade';values[31]='Legacy weekly note';
    const oldExtra=['Previous note','Contract note'];
    await pool.query('INSERT INTO portfolio_snapshot_rows(snapshot_id,source_row,project_code,source_values,source_extra_values,monthly_amounts) VALUES($1,2,$2,$3,$4,ARRAY[NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL]::numeric[])',[snapshot.id,'QA-RISK',JSON.stringify(values),JSON.stringify(oldExtra)]);
    const before=(await pool.query('SELECT * FROM portfolio_snapshot_rows WHERE snapshot_id=$1',[snapshot.id])).rows;
    await migrate(pool);await migrate(pool);
    assert.deepEqual((await pool.query('SELECT * FROM portfolio_snapshot_rows WHERE snapshot_id=$1',[snapshot.id])).rows,before);
    const upgraded=[...oldExtra,'BAU'];
    await pool.query('UPDATE portfolio_snapshot_rows SET source_extra_values=$2 WHERE snapshot_id=$1',[snapshot.id,JSON.stringify(upgraded)]);
    assert.deepEqual((await pool.query('SELECT source_extra_values FROM portfolio_snapshot_rows WHERE snapshot_id=$1',[snapshot.id])).rows[0].source_extra_values,upgraded);
    await assert.rejects(pool.query('UPDATE portfolio_snapshot_rows SET source_extra_values=$2 WHERE snapshot_id=$1',[snapshot.id,JSON.stringify([...upgraded,'invalid extra'])]));
    assert.deepEqual((await pool.query('SELECT source_extra_values FROM portfolio_snapshot_rows WHERE snapshot_id=$1',[snapshot.id])).rows[0].source_extra_values,upgraded);
    assert.equal((await pool.query("SELECT count(*)::int AS n FROM schema_migrations WHERE name='038-monitoring-project-risk.sql'")).rows[0].n,1);
  }finally{await pool.end();await db.query('DROP SCHEMA IF EXISTS '+schema+' CASCADE');await db.end();}
});
