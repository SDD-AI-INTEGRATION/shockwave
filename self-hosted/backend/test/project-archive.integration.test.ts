import 'dotenv/config';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import argon2 from 'argon2';
import {Pool} from 'pg';
import {createApp} from '../src/app.js';
import {migrate} from '../src/migrate.js';

test('G5.9 project archive and restore are Super Admin only, including for the owning PM',{skip:!process.env.DATABASE_URL},async()=>{
  const schema='test_'+randomUUID().replaceAll('-','');
  const db=new Pool({connectionString:process.env.DATABASE_URL});
  await db.query('CREATE SCHEMA '+schema);
  const pool=new Pool({connectionString:process.env.DATABASE_URL,options:'-c search_path='+schema+',public'});
  const origin='http://localhost:3000',previousOrigin=process.env.APP_ORIGIN;
  process.env.APP_ORIGIN=origin;
  const app=await createApp(pool);
  try{
    await migrate(pool);
    await pool.query("UPDATE access_groups SET data_scope='assigned' WHERE name='Manajer PMO'");
    await pool.query("INSERT INTO access_groups(name,menus,can_edit,can_approve,master_unit_id) VALUES('Denied fixture',ARRAY[]::text[],false,false,(SELECT id FROM master_units WHERE code='PMO'))");
    const password=randomUUID();
    const {rows:[admin,owner,legacy,member,viewer,outsider]}=await pool.query(`INSERT INTO users(email,name,role,password_hash,access_group_id,master_unit_id) VALUES('admin@archive.test','Admin','admin',$1,NULL,(SELECT master_unit_id FROM access_groups WHERE id=NULL)),
('owner@archive.test','Owner PM','pm',$1,(SELECT id FROM access_groups WHERE name='Manajer PMO'),(SELECT master_unit_id FROM access_groups WHERE id=(SELECT id FROM access_groups WHERE name='Manajer PMO'))),
('legacy@archive.test','Legacy PM','pm',$1,(SELECT id FROM access_groups WHERE name='Denied fixture'),(SELECT master_unit_id FROM access_groups WHERE id=(SELECT id FROM access_groups WHERE name='Denied fixture'))),
('member@archive.test','Member PM','pm',$1,(SELECT id FROM access_groups WHERE name='Manajer PMO'),(SELECT master_unit_id FROM access_groups WHERE id=(SELECT id FROM access_groups WHERE name='Manajer PMO'))),
('viewer@archive.test','Viewer','viewer',$1,(SELECT id FROM access_groups WHERE name='Denied fixture'),(SELECT master_unit_id FROM access_groups WHERE id=(SELECT id FROM access_groups WHERE name='Denied fixture'))),
('outsider@archive.test','Outside PM','pm',$1,(SELECT id FROM access_groups WHERE name='Denied fixture'),(SELECT master_unit_id FROM access_groups WHERE id=(SELECT id FROM access_groups WHERE name='Denied fixture'))) RETURNING id,email`,[await argon2.hash(password)]);
    const {rows:[p,legacyProject]}=await pool.query(`INSERT INTO projects(code,name,customer,manager_id,start_date,end_date)
      VALUES('ARCH-001','Archive Fixture','Customer',$1,'2027-01-01','2027-12-31'),
      ('ARCH-002','Legacy Owner Fixture','Customer',$2,'2027-01-01','2027-12-31') RETURNING id,code`,[owner.id,legacy.id]);
    await pool.query('INSERT INTO project_members(project_id,user_id) VALUES($1,$2),($1,$3)',[p.id,member.id,viewer.id]);
    await pool.query('INSERT INTO project_weekly_notes(project_id,last_week,current_week,updated_by) VALUES($1,$2,$3,$4)',[p.id,'Prior note','Current note',owner.id]);
    const documentId=randomUUID();
    await pool.query("INSERT INTO workspace_documents(kind,id,owner_id,project_id,data,version) VALUES('risk',$1,$2,$3,$4,1)",[documentId,owner.id,p.id,JSON.stringify({projectId:p.id,fields:{number:'Archive fixture'}})]);
    await app.listen(0,'127.0.0.1');
    const base=await app.getUrl();
    const call=(path:string,method='GET',cookie='',requestOrigin=origin)=>fetch(base+'/api'+path,{method,headers:{Origin:requestOrigin,Cookie:cookie}});
    async function login(email:string){
      const r=await fetch(base+'/api/auth/login',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({email,password})});
      assert.equal(r.status,200,await r.clone().text());
      return r.headers.getSetCookie().find(v=>v.startsWith('sw_session='))!.split(';')[0];
    }
    const [ac,oc,lc,mc,vc,xc]=await Promise.all([admin,owner,legacy,member,viewer,outsider].map(u=>login(u.email)));
    const archive=(id:string,cookie=ac,requestOrigin=origin)=>call('/projects/'+id,'DELETE',cookie,requestOrigin);
    const restore=(id:string,cookie=ac,requestOrigin=origin)=>call('/admin/archives/'+id+'/restore','POST',cookie,requestOrigin);
    const list=async(cookie:string)=>(await (await call('/projects','GET',cookie)).json()).projects;
    const ids=(rows:{id:string}[])=>rows.map(row=>row.id);
    // Prove both PMs genuinely own and can see their respective projects.
    assert.deepEqual(ids(await list(oc)),[p.id]);
    assert.deepEqual(ids(await list(lc)),[]);
    assert.deepEqual(ids(await list(mc)),[p.id]);
    assert.deepEqual(ids(await list(xc)),[]);
    const ownerPermissions=(await (await call('/auth/me','GET',oc)).json()).user.access_group;
    assert.equal(ownerPermissions.edit,true);
    assert.equal(ownerPermissions.approve,true);
    const legacyPermissions=(await (await call('/auth/me','GET',lc)).json()).user.access_group;
    assert.deepEqual(legacyPermissions.menus,[]);
    assert.deepEqual(legacyPermissions.permissions,{});
    const state=async()=>({
      projects:(await pool.query('SELECT * FROM projects ORDER BY id')).rows,
      members:(await pool.query('SELECT * FROM project_members ORDER BY project_id,user_id')).rows,
      documents:(await pool.query('SELECT * FROM workspace_documents ORDER BY kind,id')).rows,
      notes:(await pool.query('SELECT * FROM project_weekly_notes ORDER BY project_id')).rows,
      events:(await pool.query("SELECT user_id,action,resource_id FROM audit_logs WHERE action IN ('project.archived','project.restored') ORDER BY created_at,id")).rows,
    });
    const original=await state();
    for(const cookie of [oc,mc,vc,xc,lc]){
      assert.equal((await archive(p.id,cookie)).status,403);
      assert.equal((await restore(p.id,cookie)).status,403);
      assert.equal((await call('/admin/archives','GET',cookie)).status,403);
    }
    assert.equal((await archive(legacyProject.id,lc)).status,403);
    assert.equal((await restore(legacyProject.id,lc)).status,403);
    assert.equal((await archive(p.id,'')).status,401);
    assert.equal((await restore(p.id,'')).status,401);
    assert.equal((await archive(p.id,ac,'https://invalid.example.test')).status,403);
    assert.equal((await restore(p.id,ac,'https://invalid.example.test')).status,403);
    assert.deepEqual(await state(),original,'Denied operations must not mutate state or write success audit events');

    const archived=await archive(p.id);
    assert.equal(archived.status,200,await archived.clone().text());
    const archivedState=await state();
    assert.ok(archivedState.projects.find(row=>row.id===p.id).archived_at);
    assert.deepEqual(archivedState.projects.map(row=>({...row,archived_at:null})),original.projects);
    assert.deepEqual(archivedState.members,original.members);
    assert.deepEqual(archivedState.documents,original.documents);
    assert.deepEqual(archivedState.notes,original.notes);
    assert.deepEqual(archivedState.events,[{user_id:admin.id,action:'project.archived',resource_id:p.id}]);
    assert.deepEqual(ids(await list(oc)),[]);
    assert.deepEqual(ids(await list(mc)),[]);
    const archives=await call('/admin/archives','GET',ac);
    assert.equal(archives.status,200);
    assert.deepEqual(ids((await archives.json()).projects),[p.id]);
    for(const cookie of [oc,lc,mc,vc,xc]){
      assert.equal((await restore(p.id,cookie)).status,403);
      assert.equal((await archive(p.id,cookie)).status,403);
    }
    assert.deepEqual(await state(),archivedState);
    const restored=await restore(p.id);
    assert.equal(restored.status,201,await restored.clone().text());
    assert.equal((await restore(p.id)).status,201);
    const final=await state();
    assert.deepEqual(final.projects,original.projects);
    assert.deepEqual(final.members,original.members);
    assert.deepEqual(final.documents,original.documents);
    assert.deepEqual(final.notes,original.notes);
    assert.deepEqual(final.events,[...archivedState.events,{user_id:admin.id,action:'project.restored',resource_id:p.id}]);
    assert.deepEqual(ids(await list(oc)),[p.id]);
    assert.deepEqual(ids(await list(mc)),[p.id]);
  }finally{
    await app.close();await pool.end();await db.query('DROP SCHEMA '+schema+' CASCADE');await db.end();
    if(previousOrigin===undefined)delete process.env.APP_ORIGIN;else process.env.APP_ORIGIN=previousOrigin;
  }
});
