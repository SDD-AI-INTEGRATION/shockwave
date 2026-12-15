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
    const {rows:[assigned,department,all,empty]}=await pool.query(`INSERT INTO access_groups(name,menus,data_scope,can_edit,permissions) VALUES
      ('Scope assigned',ARRAY['dashboard','projects'],'assigned',false,'{"dashboard":["read"],"projects":["read"]}'),
      ('Scope department',ARRAY['dashboard','projects'],'department',false,'{"dashboard":["read"],"projects":["read"]}'),
      ('Scope all',ARRAY['dashboard','projects'],'all',false,'{"dashboard":["read"],"projects":["read"]}'),
      ('Scope empty',ARRAY[]::text[],'all',false,'{}') RETURNING id`);
    const {rows:[owner,staff,manager,global,none,pmo]}=await pool.query(`INSERT INTO users(email,name,role,password_hash,access_group_id,master_unit_id) VALUES
      ('owner@scope.test','Owner','admin',$1,NULL,$2),
      ('staff@scope.test','Staff','pm',$1,$3,$2),
      ('manager@scope.test','Manager','pm',$1,$4,$2),
      ('global@scope.test','Global','pm',$1,$5,$2),
      ('none@scope.test','None','pm',$1,$6,$2),
      ('pmo@scope.test','PMO admin','pm',$1,$7,$2) RETURNING id,email`,[hash,a.id,assigned.id,department.id,all.id,empty.id,pmoAdministratorGroupId]);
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
    await pool.query('UPDATE master_units SET active=false WHERE id=$1',[a.id]);
    assert.deepEqual(await ids(mc),[]);
  }finally{
    await app.close();await pool.end();await db.query('DROP SCHEMA '+schema+' CASCADE');await db.end();
    if(previousOrigin===undefined)delete process.env.APP_ORIGIN;else process.env.APP_ORIGIN=previousOrigin;
  }
});
