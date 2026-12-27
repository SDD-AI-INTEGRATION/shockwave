import 'dotenv/config';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import argon2 from 'argon2';
import {Pool} from 'pg';
import {createApp} from '../src/app.js';
import {migrate} from '../src/migrate.js';

test('Portfolio snapshots preserve history, ACL, exact Rupiah and operational reconciliation', {skip:!process.env.DATABASE_URL},async()=>{
  const schema='test_'+randomUUID().replaceAll('-','');
  const db=new Pool({connectionString:process.env.DATABASE_URL});
  await db.query('CREATE SCHEMA '+schema);
  const pool=new Pool({connectionString:process.env.DATABASE_URL,options:'-c search_path='+schema+',public'});
  const origin='http://localhost:3000';process.env.APP_ORIGIN=origin;
  const app=await createApp(pool);
  try{
    await migrate(pool);
    await pool.query("UPDATE access_groups SET data_scope='assigned' WHERE name='Manajer PMO'");
    await pool.query("INSERT INTO access_groups(name,menus,can_edit,can_approve,master_unit_id) VALUES('Denied fixture',ARRAY[]::text[],false,false,(SELECT id FROM master_units WHERE code='PMO'))");
    const password=randomUUID();
    await pool.query("INSERT INTO access_groups(name,menus,permissions,can_edit,can_approve,data_scope,master_unit_id) VALUES('Audit dashboard fixture',ARRAY['dashboard']::text[],'{\"dashboard\":[\"read\"]}'::jsonb,false,false,'pm_sales',(SELECT id FROM master_units WHERE code='PMO'))");
    const {rows:[admin,staff,finance,ungrouped]}=await pool.query(`INSERT INTO users(email,name,role,password_hash,access_group_id,master_unit_id) VALUES('admin@snapshot.test','Admin','admin',$1,NULL,(SELECT master_unit_id FROM access_groups WHERE id=NULL)),
('staff@snapshot.test','Staff','pm',$1,(SELECT id FROM access_groups WHERE name='Staff PMO'),(SELECT master_unit_id FROM access_groups WHERE id=(SELECT id FROM access_groups WHERE name='Staff PMO'))),
('finance@snapshot.test','Finance','pm',$1,(SELECT id FROM access_groups WHERE name='Manajer PMO'),(SELECT master_unit_id FROM access_groups WHERE id=(SELECT id FROM access_groups WHERE name='Manajer PMO'))),
('none@snapshot.test','No group','pm',$1,(SELECT id FROM access_groups WHERE name='Denied fixture'),(SELECT master_unit_id FROM access_groups WHERE id=(SELECT id FROM access_groups WHERE name='Denied fixture'))) RETURNING id,email`,[await argon2.hash(password)]);
    const {rows:[audit]}=await pool.query("INSERT INTO users(email,name,role,password_hash,access_group_id,master_unit_id) SELECT 'audit@snapshot.test','Audit','pm',$1,g.id,g.master_unit_id FROM access_groups g WHERE g.name='Audit dashboard fixture' RETURNING id,email",[await argon2.hash(password)]);
    const {rows:[linked,hidden]}=await pool.query(`INSERT INTO projects(code,name,customer,manager_id,start_date,end_date,revenue_actual,revenue_forecast,contract_value)
      VALUES('S001','Visible project','A',$1,'2027-01-01','2027-12-31',700,800,100000000),
      ('S002','Hidden project','B',$2,'2027-01-01','2027-12-31',900,1000,100000000) RETURNING id,code`,[finance.id,admin.id]);
    await pool.query(`INSERT INTO billing_milestones(project_id,name,amount,paid_amount,paid_date,invoice_date)
      VALUES($1,'Before cutoff',10000000,3000000,'2027-06-15','2027-06-01'),($1,'After cutoff',10000000,4000000,'2027-07-15','2027-07-01')`,[linked.id]);
    await app.listen(0,'127.0.0.1');const url=await app.getUrl();
    const endpoint='/v1/projects/portfolio-snapshot',period='/v1/projects/portfolio-periods',master='/v1/projects/master-project-history',q='?year=2027&month=6';
    const call=(path:string,method='GET',body?:unknown,cookie='',requestOrigin=origin)=>fetch(url+'/api'+path,{method,headers:{Origin:requestOrigin,'Content-Type':'application/json',Cookie:cookie},body:body===undefined?undefined:JSON.stringify(body)});
    async function login(email:string){const r=await call('/auth/login','POST',{email,password});assert.equal(r.status,200,await r.clone().text());const c=r.headers.getSetCookie().find(v=>v.startsWith('sw_session='))?.split(';')[0];assert.ok(c);return c;}
    const ac=await login(admin.email),sc=await login(staff.email),fc=await login(finance.email),nc=await login(ungrouped.email),auc=await login(audit.email);
    const make=(code:string,name:string,actual:number,row:number)=>{const values:(string|number|null)[]=Array(32).fill(null);values[1]=code;values[2]=name;values[10]=100;values[11]=actual;values[18]=12.123456;values[25]='BILLING-SECRET';values[30]='CONCLUSION-SECRET';values[31]='FINANCE-NOTE-SECRET';return {row,values}};
    const rows=[make(linked.code,'Visible project',20.125,2),make(hidden.code,'Hidden project',30,3),make('EXT','Workbook only',10,4)];
    const input={year:2027,month:6,expectedSnapshotId:null,rows};
    const write=(data:unknown,cookie=ac)=>call(endpoint,'POST',data,cookie);
    const read=(cookie=ac,revision='')=>call(endpoint+q+revision,'GET',undefined,cookie);
    assert.equal((await call(period)).status,401);
    assert.equal((await call(master)).status,401);
    for(const c of [fc,sc,nc])assert.equal((await call(master,'GET',undefined,c)).status,403);
    const emptyMaster=await call(master,'GET',undefined,ac);
    assert.equal(emptyMaster.status,200);
    assert.deepEqual(await emptyMaster.json(),{entries:[]});
    assert.equal((await read(nc)).status,403);
    assert.deepEqual((await (await read(sc)).json()),{snapshot:null,rows:[],scope:'visible'});
    for(const c of [fc,sc,nc])assert.equal((await write(input,c)).status,403);
    assert.equal((await call(endpoint,'POST',input,ac,'https://invalid.example.test')).status,403);
    assert.equal((await write({...input,rows:[rows[0],{...rows[0],row:3}]})).status,400);
    assert.equal((await write({...input,rows:[rows[0],make(' s001 ','Duplicate normalized code',10,3)]})).status,400);
    assert.equal((await pool.query('SELECT count(*)::int AS n FROM portfolio_snapshots')).rows[0].n,0);
    assert.equal((await write({...input,rows:[{row:2,values:['invalid']}]})).status,400);
    const invalid=make('BAD','Bad',1,2);invalid.values[11]='20';
    assert.equal((await write({...input,rows:[invalid]})).status,400);
    const fractional=make('BAD','Bad',0.0000001,2);assert.equal((await write({...input,rows:[fractional]})).status,400);
    assert.equal((await call(endpoint+'?year=2027&month=13','GET',undefined,ac)).status,400);
    const created=await write(input);assert.ok(created.ok,await created.clone().text());
    const saved=await created.json();assert.equal(saved.count,3);assert.equal(saved.linked,2);assert.equal(saved.unlinked,1);
    const current=await read();assert.equal(current.status,200,await current.clone().text());
    const all=await current.json();assert.equal(all.rows.length,3);assert.equal(all.rows[0].actual_amount,'20125000');assert.equal(all.rows[0].monthly_amounts[6],'12123456');assert.equal(all.rows[0].monthly_amounts[0],null);assert.equal(Number(all.rows[0].paid_through_cutoff),3000000);assert.equal(all.rows[2].project_id,null);assert.deepEqual(all.rows.map((row:{link_state:string})=>row.link_state),['linked','linked','unlinked']);
    const f=await read(fc);assert.equal(f.status,200,await f.clone().text());const visible=await f.json();assert.equal(visible.scope,'visible');assert.deepEqual(visible.rows.map((r:{project_id:string})=>r.project_id),[linked.id]);
    await pool.query('INSERT INTO project_members(project_id,user_id) VALUES($1,$2)',[linked.id,staff.id]);
    const staffRead=await read(sc);assert.equal(staffRead.status,200,await staffRead.clone().text());
    const scopedStaff=await staffRead.json();assert.equal(scopedStaff.scope,'visible');
    assert.deepEqual(scopedStaff.rows.map((r:{project_id:string})=>r.project_id),[linked.id]);
    const redacted=scopedStaff.rows[0];assert.equal(redacted.source_values[2],'Visible project');
    assert.deepEqual(redacted.source_values.slice(10,24),rows[0].values.slice(10,24));
    assert.equal(redacted.source_values[25],'BILLING-SECRET');assert.equal(redacted.source_values[30],null);assert.equal(redacted.source_values[31],null);
    assert.equal(redacted.contract_amount,'100000000');assert.equal(redacted.actual_amount,'20125000');assert.equal(redacted.paid_through_cutoff,all.rows[0].paid_through_cutoff);assert.equal(redacted.monthly_amounts[6],'12123456');
    assert.doesNotMatch(JSON.stringify(scopedStaff),/Hidden project|Workbook only|CONCLUSION-SECRET|FINANCE-NOTE-SECRET/);
    assert.equal((await call('/projects/'+linked.id+'/finance','GET',undefined,sc)).status,403);
    assert.equal((await call(master,'GET',undefined,sc)).status,403);
    assert.deepEqual((await (await call(period,'GET',undefined,sc)).json()).map((r:{id:string})=>r.id),[saved.snapshot.id]);
    assert.equal((await call('/v1/projects/'+hidden.id+'/portfolio-detail','GET',undefined,sc)).status,403);
    // Audit PM-only scope sees its explicitly mapped project, with no finance or import access.
    const {rows:[auditPm]}=await pool.query("INSERT INTO master_entries(kind,name,user_id) VALUES('pm','Audit QA',$1) RETURNING id",[audit.id]);
    await pool.query('UPDATE projects SET master_pm_id=$2 WHERE id=$1',[hidden.id,auditPm.id]);
    const auditReport=await (await read(auc)).json();assert.deepEqual(auditReport.rows.map((row:{project_id:string})=>row.project_id),[hidden.id]);
    assert.equal(auditReport.rows[0].source_row,2);assert.equal(auditReport.rows[0].source_values[0],1);
    assert.equal(auditReport.rows[0].actual_amount,null);assert.doesNotMatch(JSON.stringify(auditReport),/Visible project|Workbook only|BILLING-SECRET|CONCLUSION-SECRET|FINANCE-NOTE-SECRET/);
    assert.equal((await call('/v1/projects/'+hidden.id+'/portfolio-detail','GET',undefined,auc)).status,403);
    assert.equal((await write(input,auc)).status,403);assert.equal((await call(master,'GET',undefined,auc)).status,403);
    await pool.query('UPDATE projects SET master_pm_id=NULL WHERE id=$1',[hidden.id]);
    await pool.query('DELETE FROM project_members WHERE project_id=$1 AND user_id=$2',[linked.id,staff.id]);
    assert.equal((await write(input)).status,409);
    const rev=await write({...input,expectedSnapshotId:saved.snapshot.id,rows:[make(linked.code,'Visible project',25,2)]});assert.ok(rev.ok,await rev.clone().text());assert.equal((await rev.json()).snapshot.revision,2);
    const history=await read(ac,'&revision=1');assert.equal((await history.json()).rows.length,3);
    assert.equal((await (await read()).json()).rows[0].actual_amount,'25000000');
    assert.equal((await (await call(period,'GET',undefined,ac)).json()).length,2);
    const masterResponse=await call(master,'GET',undefined,ac);
    assert.equal(masterResponse.status,200);
    const masterEntries=(await masterResponse.json()).entries;
    assert.deepEqual(masterEntries.map((entry:any)=>[entry.year,entry.month,entry.revision,entry.project_count,entry.latest_for_period,entry.uploaded_by]),[
      [2027,6,2,1,true,'Admin'],[2027,6,1,3,false,'Admin']
    ]);
    assert.equal(masterEntries[1].id,saved.snapshot.id);
    assert.ok(Number.isFinite(Date.parse(masterEntries[0].created_at)));
    assert.deepEqual(Object.keys(masterEntries[0]).sort(),['created_at','file_name','id','is_active','latest_for_period','month','project_count','revision','scan_state','size_bytes','uploaded_by','year']);
    assert.ok(masterEntries.every((entry:{is_active:boolean})=>!entry.is_active),'JSON-only history cannot become the active workbook');
    assert.equal(masterEntries[0].file_name,null);
    assert.equal(masterEntries[1].size_bytes,null);
    assert.equal((await call(master+'/'+saved.snapshot.id+'/file','GET',undefined,ac)).status,409);
    assert.equal((await call(master,'GET',undefined,fc)).status,403);
    assert.equal((await pool.query('SELECT count(*)::int AS n FROM portfolio_snapshot_rows')).rows[0].n,4);
    assert.equal(Number((await pool.query('SELECT revenue_actual FROM projects WHERE id=$1',[linked.id])).rows[0].revenue_actual),700);
    assert.equal((await pool.query('SELECT count(*)::int AS n FROM billing_milestones')).rows[0].n,2);
    assert.equal((await pool.query("SELECT count(*)::int AS n FROM audit_logs WHERE action='portfolio.snapshot.imported'")).rows[0].n,2);
    await pool.query('UPDATE projects SET archived_at=now() WHERE id=$1',[linked.id]);
    assert.equal((await (await read(fc)).json()).snapshot,null);
    const archivedAdmin=(await (await read()).json()).rows[0];
    assert.equal(archivedAdmin.project_id,null);
    assert.equal(archivedAdmin.link_state,'unavailable');
    assert.equal(archivedAdmin.paid_through_cutoff,null);
    const storedArchived=(await pool.query('SELECT project_id FROM portfolio_snapshot_rows WHERE snapshot_id=$1 AND source_row=2',[saved.snapshot.id])).rows[0];
    assert.equal(storedArchived.project_id,linked.id,'Archive does not rewrite historical linkage');
    await pool.query('UPDATE projects SET archived_at=NULL WHERE id=$1',[linked.id]);
    assert.equal((await (await read(fc)).json()).rows[0].project_id,linked.id);

    // Both code and normalized name must match at publication.
    const mismatched=await write({year:2027,month:7,expectedSnapshotId:null,rows:[
      make(linked.code,'Different name',1,2),make('UNMATCHED','Visible project',1,3)
    ]});
    assert.ok(mismatched.ok,await mismatched.clone().text());
    assert.equal((await mismatched.json()).linked,0);
    const mismatches=await call(endpoint+'?year=2027&month=7','GET',undefined,ac);
    assert.deepEqual((await mismatches.json()).rows.map((row:{project_id:string|null})=>row.project_id),[null,null]);
    assert.equal((await (await call(endpoint+'?year=2027&month=7','GET',undefined,fc)).json()).snapshot,null);
    const normalized=await write({year:2027,month:8,expectedSnapshotId:null,rows:[make(linked.code,'  VISIBLE PROJECT  ',1,2)]});
    assert.ok(normalized.ok,await normalized.clone().text());
    assert.equal((await normalized.json()).linked,1);

    // Operational edits keep the persisted UUID and immutable workbook rows.
    const before=(await pool.query('SELECT * FROM portfolio_snapshot_rows WHERE snapshot_id=$1 ORDER BY source_row',[saved.snapshot.id])).rows;
    const beforeMembers=(await pool.query('SELECT count(*)::int AS n FROM project_members')).rows[0].n;
    const draft={name:'Visible project renamed',customer:'A',pm:finance.id,sales:'',pillar:'IT Infrastructure',status:'Aktif',start:'2027-01-01',end:'2027-12-31',value:100000000,resource:null,billing:'',notes:'Updated operational note'};
    assert.equal((await call('/v1/projects/'+linked.id,'PATCH',draft,sc)).status,403);
    const edited=await call('/v1/projects/'+linked.id,'PATCH',draft,fc);
    assert.ok(edited.ok,await edited.clone().text());
    assert.deepEqual((await pool.query('SELECT * FROM portfolio_snapshot_rows WHERE snapshot_id=$1 ORDER BY source_row',[saved.snapshot.id])).rows,before);
    assert.equal((await pool.query('SELECT count(*)::int AS n FROM project_members')).rows[0].n,beforeMembers);
    const oldRow=(await (await read(fc,'&revision=1')).json()).rows[0];
    assert.equal(oldRow.project_id,linked.id);
    assert.equal(oldRow.source_values[2],'Visible project');
    assert.equal((await pool.query('SELECT name FROM projects WHERE id=$1',[linked.id])).rows[0].name,'Visible project renamed');

    // G5.7: current master unit comes from the explicit business PM, not the ACL owner.
    const {rows:[pmo]}=await pool.query("SELECT id,name,code FROM master_units WHERE code='PMO'");
    const {rows:[ops]}=await pool.query("INSERT INTO master_units(name,code) VALUES('Operations Fixture','OPR') RETURNING id,name,code");
    const unitShape=(u:{name:string;code:string})=>({name:u.name,code:u.code});
    const {rows:[opsRole]}=await pool.query("INSERT INTO access_groups(name,menus,permissions,can_edit,can_approve,data_scope,master_unit_id) SELECT 'Operations finance fixture',menus,permissions,can_edit,can_approve,data_scope,$1 FROM access_groups WHERE name='Manajer PMO' RETURNING id",[ops.id]);
    await pool.query('UPDATE users SET master_unit_id=$2,access_group_id=$3 WHERE id=$1',[finance.id,ops.id,opsRole.id]);
    await pool.query('UPDATE users SET master_unit_id=$2 WHERE id=$1',[staff.id,pmo.id]);
    const {rows:[standalone,accountPm]}=await pool.query("INSERT INTO master_entries(kind,name,unit_id,user_id) VALUES('pm','Standalone PM',$1,NULL),('pm','Account PM',NULL,$2) RETURNING id",[pmo.id,staff.id]);
    const list=async(cookie=ac)=>(await (await call('/projects','GET',undefined,cookie)).json()).projects;
    const pmOf=async(cookie=ac)=>(await list(cookie)).find((row:{id:string})=>row.id===linked.id)?.pm_unit;
    assert.deepEqual(await pmOf(),unitShape(ops));
    await pool.query('UPDATE projects SET master_pm_id=$2,master_pm_name=$3,pm_unassigned=true WHERE id=$1',[linked.id,standalone.id,'Standalone PM']);
    assert.deepEqual(await pmOf(),unitShape(pmo));
    assert.deepEqual(await pmOf(fc),unitShape(pmo));
    assert.equal(await pmOf(sc),undefined);
    const masterRow=make(linked.code,'Visible project renamed',1,2);masterRow.values[28]='  STANDALONE PM  ';
    const workbookOnly=make('UNIT-ONLY','Workbook only',1,3);workbookOnly.values[28]='Standalone PM';
    const stale=make(hidden.code,'Hidden project',1,4);stale.values[28]='Standalone PM';
    const mapped=await write({year:2027,month:9,expectedSnapshotId:null,rows:[masterRow,workbookOnly,stale]});
    assert.ok(mapped.ok,await mapped.clone().text());
    const mappedRead=async(cookie=ac)=>(await (await call(endpoint+'?year=2027&month=9','GET',undefined,cookie)).json()).rows;
    assert.deepEqual((await mappedRead()).map((r:{pm_unit:unknown})=>r.pm_unit),[unitShape(pmo),unitShape(pmo),null]);
    assert.deepEqual((await mappedRead(fc)).map((r:{pm_unit:unknown})=>r.pm_unit),[unitShape(pmo)]);
    assert.equal((await mappedRead())[1].project_id,null);
    assert.equal(Object.hasOwn((await mappedRead())[0],'pm_label'),false);
    await pool.query("UPDATE users SET name='Standalone PM' WHERE id=$1",[staff.id]);
    assert.equal((await mappedRead())[1].pm_unit,null,'Ambiguous name cannot resolve unit metadata');
    await pool.query("UPDATE users SET name='Staff' WHERE id=$1",[staff.id]);
    await pool.query('UPDATE projects SET master_pm_id=$2,master_pm_name=$3 WHERE id=$1',[linked.id,accountPm.id,'Staff']);
    assert.deepEqual(await pmOf(),unitShape(pmo));
    assert.equal((await mappedRead())[0].pm_unit,null,'Old workbook PM label must not inherit new PM unit');
    const {rows:[opsStaff]}=await pool.query("INSERT INTO access_groups(name,menus,permissions,can_edit,can_approve,data_scope,pmo_authority,master_unit_id) SELECT 'Operations staff fixture',menus,permissions,can_edit,can_approve,data_scope,pmo_authority,$1 FROM access_groups WHERE name='Staff PMO' RETURNING id",[ops.id]);
    await pool.query('UPDATE users SET master_unit_id=$2,access_group_id=$3 WHERE id=$1',[staff.id,ops.id,opsStaff.id]);
    assert.deepEqual(await pmOf(),unitShape(ops));
    await pool.query('UPDATE projects SET master_pm_id=NULL,master_pm_name=$2 WHERE id=$1',[linked.id,'']);
    assert.equal(await pmOf(),null,'Unassigned PM must not inherit ACL owner unit');
    assert.equal((await pool.query('SELECT manager_id FROM projects WHERE id=$1',[linked.id])).rows[0].manager_id,finance.id);
    assert.equal((await pool.query('SELECT count(*)::int AS n FROM project_members')).rows[0].n,beforeMembers);
  }finally{await app.close();await pool.end();await db.query('DROP SCHEMA '+schema+' CASCADE');await db.end();}
});
