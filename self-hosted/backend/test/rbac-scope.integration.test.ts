import 'dotenv/config';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import argon2 from 'argon2';
import {Pool} from 'pg';
import {createApp} from '../src/app.js';
import {migrate} from '../src/migrate.js';
import {pmoAdministratorGroupId} from '../src/menu-access.js';

test('RBAC scopes apply to direct project access and shared lists without granting system admin',{skip:!process.env.DATABASE_URL},async()=>{
  const schema='test_'+randomUUID().replaceAll('-','');
  const db=new Pool({connectionString:process.env.DATABASE_URL});
  await db.query('CREATE SCHEMA '+schema);
  const pool=new Pool({connectionString:process.env.DATABASE_URL,options:'-c search_path='+schema+',public'});
  const origin='http://localhost:3000',previousOrigin=process.env.APP_ORIGIN;
  process.env.APP_ORIGIN=origin;
  const app=await createApp(pool);
  try{
    await migrate(pool);
    const password=randomUUID(),hash=await argon2.hash(password);
    const {rows:[a,b]}=await pool.query("INSERT INTO master_units(name,code) VALUES('Department A','AA'),('Department B','BB') RETURNING id");
    const {rows:[assigned,department,all,empty]}=await pool.query(`INSERT INTO access_groups(name,menus,data_scope,can_edit,permissions,master_unit_id) VALUES
      ('Scope assigned',ARRAY['dashboard','projects'],'assigned',false,'{"dashboard":["read"],"projects":["read"]}',$1),
      ('Scope department',ARRAY['dashboard','projects'],'department',false,'{"dashboard":["read"],"projects":["read"]}',$1),
      ('Scope all',ARRAY['dashboard','projects'],'all',false,'{"dashboard":["read"],"projects":["read"]}',$1),
      ('Scope empty',ARRAY[]::text[],'all',false,'{}',$1) RETURNING id`,[a.id]);
    const {rows:[owner,staff,manager,global,none,pmo]}=await pool.query(`INSERT INTO users(email,name,role,password_hash,access_group_id,master_unit_id) VALUES
      ('owner@scope.test','Owner','admin',$1,NULL,$2),
      ('staff@scope.test','Staff','pm',$1,$3,$2),
      ('manager@scope.test','Manager','pm',$1,$4,$2),
      ('global@scope.test','Global','pm',$1,$5,$2),
      ('none@scope.test','None','pm',$1,$6,$2),
      ('pmo@scope.test','PMO admin','pm',$1,$7,(SELECT master_unit_id FROM access_groups WHERE id=$7)) RETURNING id,email`,[hash,a.id,assigned.id,department.id,all.id,empty.id,pmoAdministratorGroupId]);
    const {rows:[pa,pb,pnull]}=await pool.query(`INSERT INTO projects(code,name,customer,manager_id,owner_department_id,start_date,end_date) VALUES
      ('SCOPE-A','Scope A','Customer',$1,$2,'2027-01-01','2027-12-31'),
      ('SCOPE-B','Scope B','Customer',$1,$3,'2027-01-01','2027-12-31'),
      ('SCOPE-N','Scope unknown','Customer',$1,NULL,'2027-01-01','2027-12-31') RETURNING id`,[owner.id,a.id,b.id]);
    await pool.query('INSERT INTO project_members(project_id,user_id) VALUES($1,$2),($1,$3)',[pb.id,staff.id,manager.id]);
    await app.listen(0,'127.0.0.1');
    const base=await app.getUrl();
    async function login(email:string){
      const r=await fetch(base+'/api/auth/login',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({email,password})});
      assert.equal(r.status,200,await r.clone().text());
      return r.headers.getSetCookie().find(v=>v.startsWith('sw_session='))!.split(';')[0];
    }
    const [sc,mc,gc,nc,pc]=await Promise.all([staff,manager,global,none,pmo].map(u=>login(u.email)));
    const call=(path:string,cookie:string,method='GET',body?:unknown)=>fetch(base+'/api'+path,{method,headers:{Origin:origin,Cookie:cookie,'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});
    async function ids(cookie:string){const response=await call('/projects',cookie);assert.equal(response.status,200,await response.clone().text());return (await response.json()).projects.map((row:{id:string})=>row.id).sort();}
    assert.deepEqual(await ids(sc),[pb.id]);
    assert.deepEqual(await ids(mc),[pa.id]);
    assert.deepEqual(await ids(gc),[pa.id,pb.id,pnull.id].sort());
    assert.deepEqual(await ids(nc),[]);
    assert.deepEqual(await ids(pc),[pa.id,pb.id,pnull.id].sort());
    assert.equal((await call('/projects/'+pa.id+'/members',mc)).status,200);
    assert.equal((await call('/projects/'+pb.id+'/members',mc)).status,403);
    assert.equal((await call('/projects/'+pnull.id+'/members',mc)).status,403);
    assert.equal((await call('/projects/'+pa.id+'/members',sc)).status,403);
    assert.equal((await call('/v1/workspace/master',pc)).status,200);
    assert.equal((await call('/v1/workspace/master',pc,'POST',{kind:'unit'})).status,403);
    assert.equal((await call('/v1/workspace',pc)).status,403);
    assert.equal((await call('/admin/archives',pc)).status,403);
    assert.equal((await call('/projects/'+pa.id,pc,'DELETE')).status,403);
    // Production-like group names, PMO department and existing staff assignment table.
    const {rows:[pmoUnit]}=await pool.query("SELECT id FROM master_units WHERE code='PMO'");
    const {rows:[staffGroup]}=await pool.query("UPDATE access_groups SET menus=ARRAY['dashboard','operations','mom'],permissions='{\"dashboard\":[\"read\"],\"operations\":[\"read\",\"update\"],\"mom\":[\"read\"]}'::jsonb WHERE name='Staff PMO' RETURNING id");
    const {rows:[managerGroup]}=await pool.query(`INSERT INTO access_groups(name,menus,data_scope,can_edit,can_approve,permissions,pmo_authority,master_unit_id)
      VALUES('Manager PMO',ARRAY['dashboard','projects','approvals','finance'],'all',true,true,'{"dashboard":["read"],"projects":["read","update"],"approvals":["read","update"],"finance":["read"]}','manager',$1) RETURNING id`,[pmoUnit.id]);
    const {rows:[denied]}=await pool.query("INSERT INTO access_groups(name,menus,can_edit,can_approve,master_unit_id) VALUES('Denied fixture',ARRAY[]::text[],false,false,$1) RETURNING id",[pmoUnit.id]);
    const {rows:[delegator,delegate,ungrouped]}=await pool.query(`INSERT INTO users(email,name,role,password_hash,access_group_id,master_unit_id) VALUES
      ('delegator@scope.test','Manager PMO','pm',$1,$2,$3),
      ('delegate@scope.test','Staff PMO','pm',$1,$4,$3),
      ('ungrouped@scope.test','No business permissions','pm',$1,$5,$3) RETURNING id,email`,[hash,managerGroup.id,pmoUnit.id,staffGroup.id,denied.id]);
    const [dc,tc,uc]=await Promise.all([delegator,delegate,ungrouped].map(u=>login(u.email)));
    assert.deepEqual(await ids(dc),[pa.id,pb.id,pnull.id].sort());
    assert.deepEqual(await ids(tc),[]);
    await pool.query('UPDATE projects SET manager_id=$1 WHERE id=$2',[delegate.id,pnull.id]);
    // With hybrid, a mapped PM fallback grants access only while this user is manager.
    assert.deepEqual(await ids(tc),[pnull.id]);
    assert.equal((await call('/projects/'+pnull.id+'/modules/operations',tc)).status,200);
    assert.equal((await call('/projects/'+pa.id+'/modules/operations',tc)).status,403);
    await pool.query('UPDATE projects SET manager_id=$1 WHERE id=$2',[owner.id,pnull.id]);
    assert.deepEqual(await ids(tc),[]);
    await pool.query("UPDATE access_groups SET name='Renamed PMO Manager' WHERE id=$1",[managerGroup.id]);
    await pool.query("UPDATE access_groups SET name='Renamed PMO Staff' WHERE id=$1",[staffGroup.id]);
    assert.deepEqual(await ids(uc),[]);
    assert.equal((await call('/project-workflow-scope',uc)).status,200);
    assert.equal((await call('/auth/me',uc)).status,200);
    const members='/projects/'+pb.id+'/members', options='/projects/'+pb.id+'/member-options';
    assert.equal((await call(options,dc)).status,200);
    assert.deepEqual((await (await call(options,dc)).json()).users.map((u:{id:string})=>u.id),[delegate.id]);
    assert.equal((await call(members,dc,'POST',{user_id:pmo.id})).status,403);
    assert.equal((await call(members,pc,'POST',{user_id:delegate.id})).status,403);
    assert.equal((await call(members,dc,'POST',{user_id:delegate.id})).status,201);
    assert.deepEqual(await ids(tc),[pb.id]);
    assert.equal((await call('/projects/'+pb.id+'/modules/operations',tc)).status,200);
    assert.equal((await call('/projects/'+pa.id+'/modules/operations',tc)).status,403);
    const editDetail='/v1/projects/'+pb.id+'/operations-edit-detail';
    const detailResponse=await call(editDetail,tc);
    assert.equal(detailResponse.status,200);
    const scopedDetail=await detailResponse.json();
    assert.equal(Number(scopedDetail.value),0);
    assert.equal((await call('/v1/projects/'+pa.id+'/operations-edit-detail',tc)).status,403);
    const scopedDraft={name:'Scope B',customer:'Customer',pm:null,sales:'',pillar:'IT Infrastructure',status:'Aktif',start:null,end:null,value:321,resource:null,billing:'Scoped invoice terms',notes:'Scoped contract notes',weeklyNotes:{weeklyBaseline:scopedDetail.weeklyNotes,currentWeek:'Scoped QA note'}};
    assert.equal((await call('/v1/projects/'+pb.id,tc,'PATCH',scopedDraft)).status,200);
    assert.equal(Number((await (await call(editDetail,tc)).json()).value),321);
    const {rows:[scopedSnapshot]}=await pool.query("INSERT INTO portfolio_snapshots(year,month,revision) VALUES(2027,1,1) RETURNING id");
    await pool.query("INSERT INTO portfolio_active_publication(singleton,snapshot_id) VALUES(true,$1)",[scopedSnapshot.id]);
    const portfolio={snapshotId:scopedSnapshot.id,version:0,alias:'Scoped alias',division:'Scoped division',billingStatus:'Ya',documentStatus:'LKP',conclusion:'BAU',contract:'5000000',actual:'2500000',months:Array.from({length:12},(_,i)=>i===0?'2500000':null)};
    const portfolioDraft={...scopedDraft,weeklyNotes:undefined,portfolio};
    assert.equal((await call('/v1/projects/'+pb.id,tc,'PATCH',portfolioDraft)).status,200);
    const workbook=await (await call('/v1/projects/'+pb.id+'/portfolio-detail',tc)).json();
    assert.equal(workbook.row.contract_amount,'5000000');assert.equal(workbook.row.monthly_amounts[0],'2500000');
    assert.equal((await call('/v1/projects/'+pb.id,tc,'PATCH',portfolioDraft)).status,409,'Stale portfolio version is rejected');
    const {conclusion:legacyConclusion,...riskPortfolio}=portfolio;
    assert.equal(legacyConclusion,'BAU');
    const riskDraft={...portfolioDraft,portfolio:{...riskPortfolio,version:1,risk:'Perlu Atensi'}};
    assert.equal((await call('/v1/projects/'+pb.id,tc,'PATCH',riskDraft)).status,200);
    const riskRead=await (await call('/v1/projects/'+pb.id+'/portfolio-detail',tc)).json();
    assert.equal(riskRead.row.source_values[34],'Perlu Atensi');assert.equal(riskRead.row.source_values[30],'BAU');
    assert.equal(riskRead.row.monthly_amounts[0],'2500000');
    assert.equal((await call('/v1/projects/'+pb.id,tc,'PATCH',{...portfolioDraft,portfolio:{...portfolio,version:2}})).status,200,'A legacy client can still edit without clearing Risk');
    assert.equal((await (await call('/v1/projects/'+pb.id+'/portfolio-detail',tc)).json()).row.source_values[34],'Perlu Atensi');
    assert.equal((await call('/v1/projects/'+pb.id,tc,'PATCH',{...riskDraft,portfolio:{...riskDraft.portfolio,version:3,risk:'invalid'}})).status,400);
    const raw=Array(32).fill(null);raw[1]='QA-STATUS';raw[2]='Scope B';raw[24]='Open';
    await pool.query("INSERT INTO portfolio_snapshot_rows(snapshot_id,source_row,project_code,project_id,source_values,monthly_amounts) VALUES($1,2,'QA-STATUS',$2,$3,ARRAY[NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL]::numeric[])",[scopedSnapshot.id,pb.id,JSON.stringify(raw)]);
    const reportDraft={...scopedDraft,weeklyNotes:undefined,portfolio:{...portfolio,version:3,reportStatus:'Close'}};
    assert.equal((await call('/v1/projects/'+pb.id,tc,'PATCH',reportDraft)).status,200);
    assert.equal((await (await call('/v1/projects/'+pb.id+'/portfolio-detail',tc)).json()).row.source_values[24],'Close');
    assert.equal((await pool.query('SELECT status FROM projects WHERE id=$1',[pb.id])).rows[0].status,'active');
    assert.equal((await pool.query('SELECT source_values->>24 AS status FROM portfolio_snapshot_rows WHERE snapshot_id=$1 AND project_id=$2',[scopedSnapshot.id,pb.id])).rows[0].status,'Open');
    assert.equal((await call('/v1/projects/'+pa.id,tc,'PATCH',{...reportDraft,name:'Scope A'})).status,403);
    assert.equal((await call('/v1/projects/'+pb.id,tc,'PATCH',reportDraft)).status,409);
    assert.equal((await call('/v1/projects/'+pa.id,tc,'PATCH',{...riskDraft,name:'Scope A'})).status,403);
    assert.equal((await call('/v1/projects/'+pa.id,tc,'PATCH',{...portfolioDraft,name:'Scope A'})).status,403);
    assert.equal((await call('/v1/projects/'+pa.id,tc,'PATCH',{...scopedDraft,name:'Scope A'})).status,403);
    const current=await (await call(editDetail,tc)).json();
    assert.equal(current.weeklyNotes.currentWeek,'Scoped QA note');
    assert.equal((await call('/v1/projects/'+pb.id,tc,'PATCH',{...scopedDraft,value:0,billing:'',notes:'',weeklyNotes:{weeklyBaseline:current.weeklyNotes,currentWeek:scopedDetail.weeklyNotes.currentWeek}})).status,200);
    assert.equal((await call('/v1/workspace/corporate-targets',tc,'PUT',{})).status,403);
    assert.equal((await call(members,tc,'POST',{user_id:ungrouped.id})).status,403);
    await pool.query("INSERT INTO notifications(user_id,project_id,level,title,body,dedupe_key) VALUES($1,$2,'info','Fixture assignment','Fixture','fixture-revoke')",[delegate.id,pb.id]);
    assert.equal((await (await call('/notifications',tc)).json()).notifications.length,1);
    assert.equal((await call(members+'/'+delegate.id,dc,'DELETE')).status,200);
    assert.deepEqual(await ids(tc),[]);
    assert.equal((await call('/projects/'+pb.id+'/modules/operations',tc)).status,403);
    assert.equal((await (await call('/notifications',tc)).json()).notifications.length,0);
    assert.equal((await call('/projects/'+pb.id+'/contract',dc,'PUT',{contract_number:'unauthorized',contract_value:100})).status,403);
    assert.equal((await call('/projects/'+pb.id+'/metadata',dc,'PATCH',{pillar:'IT Infrastructure',sub_pillar:'',revenue_actual:100})).status,403);
    assert.equal((await call('/v1/projects/'+pb.id,dc,'PATCH',{name:'Scope B',customer:'Customer',pm:null,sales:'',pillar:'IT Infrastructure',status:'Aktif',start:null,end:null,value:999,resource:null,billing:'',notes:''})).status,403);
    assert.equal(Number((await pool.query('SELECT contract_value FROM projects WHERE id=$1',[pb.id])).rows[0].contract_value),0);
    assert.equal((await call('/projects/'+pb.id+'/members/'+pmo.id,dc,'DELETE')).status,403);
    const draft={name:'Scope B',customer:'Customer',pm:delegate.id,sales:'',pillar:'IT Infrastructure',status:'Aktif',start:null,end:null,value:null,resource:null,billing:'',notes:''};
    assert.equal((await call('/v1/projects/'+pb.id,dc,'PATCH',draft)).status,403);
    assert.equal((await pool.query('SELECT manager_id FROM projects WHERE id=$1',[pb.id])).rows[0].manager_id,owner.id);
    await pool.query("UPDATE access_groups SET can_edit=true,permissions='{\"dashboard\":[\"read\"],\"projects\":[\"read\",\"update\"]}' WHERE id=$1",[department.id]);
    assert.equal((await call('/v1/projects/'+pa.id,mc,'PATCH',{...draft,name:'Scope A',pm:null,departmentId:b.id})).status,403);
    assert.equal((await pool.query('SELECT owner_department_id FROM projects WHERE id=$1',[pa.id])).rows[0].owner_department_id,a.id);
    // A global scope is not an approval for the project-owner stage.
    const {rows:[approval]}=await pool.query("INSERT INTO approvals(project_id,kind,resource_id,title,requested_by) VALUES($1,'weekly_report','week:99','Synthetic staged approval',$2) RETURNING id",[pb.id,staff.id]);
    await pool.query("INSERT INTO approval_steps(approval_id,step,approver_role) VALUES($1,1,'project_manager'),($1,2,'pmo')",[approval.id]);
    const decision='/approvals/'+approval.id+'/decision';
    const ownerCookie=await login(owner.email);
    assert.equal((await call(decision,dc,'POST',{decision:'approved'})).status,403);
    assert.equal((await call(decision,ownerCookie,'POST',{decision:'approved'})).status,200);
    assert.equal((await call(decision,pc,'POST',{decision:'approved'})).status,403);
    assert.equal((await call(decision,ownerCookie,'POST',{decision:'approved'})).status,403);
    assert.equal((await call(decision,dc,'POST',{decision:'rejected',note:'Fixture rejection'})).status,200);
    assert.equal((await pool.query('SELECT status FROM approvals WHERE id=$1',[approval.id])).rows[0].status,'rejected');
    await pool.query('UPDATE master_units SET active=false WHERE id=$1',[a.id]);
    assert.deepEqual(await ids(mc),[]);
  }finally{
    await app.close();await pool.end();await db.query('DROP SCHEMA '+schema+' CASCADE');await db.end();
    if(previousOrigin===undefined)delete process.env.APP_ORIGIN;else process.env.APP_ORIGIN=previousOrigin;
  }
});
