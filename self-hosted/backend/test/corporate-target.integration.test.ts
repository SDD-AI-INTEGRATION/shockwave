import 'dotenv/config';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import argon2 from 'argon2';
import {Pool} from 'pg';
import {createApp} from '../src/app.js';
import {migrate} from '../src/migrate.js';

test('Corporate target persistence, finance RBAC, optimistic locking and audit', {skip:!process.env.DATABASE_URL},async()=>{
  const schema='test_'+randomUUID().replaceAll('-','');
  const db=new Pool({connectionString:process.env.DATABASE_URL});
  await db.query('CREATE SCHEMA '+schema);
  const pool=new Pool({connectionString:process.env.DATABASE_URL,options:'-c search_path='+schema+',public'});
  const origin='http://localhost:3000';
  process.env.APP_ORIGIN=origin;
  const app=await createApp(pool);
  try{
    await migrate(pool);
    await pool.query("INSERT INTO access_groups(name,menus,can_edit,can_approve,master_unit_id) VALUES('Denied fixture',ARRAY[]::text[],false,false,(SELECT id FROM master_units WHERE code='PMO'))");
    const password=randomUUID();
    const {rows:[admin,staff,finance,ungrouped]}=await pool.query(`INSERT INTO users(email,name,role,password_hash,access_group_id,master_unit_id) VALUES('admin@target.test','Admin','admin',$1,NULL,(SELECT master_unit_id FROM access_groups WHERE id=NULL)),
('staff@target.test','Staff','pm',$1,(SELECT id FROM access_groups WHERE name='Staff PMO'),(SELECT master_unit_id FROM access_groups WHERE id=(SELECT id FROM access_groups WHERE name='Staff PMO'))),
('finance@target.test','Finance','pm',$1,(SELECT id FROM access_groups WHERE name='Manajer PMO'),(SELECT master_unit_id FROM access_groups WHERE id=(SELECT id FROM access_groups WHERE name='Manajer PMO'))),
('none@target.test','No group','pm',$1,(SELECT id FROM access_groups WHERE name='Denied fixture'),(SELECT master_unit_id FROM access_groups WHERE id=(SELECT id FROM access_groups WHERE name='Denied fixture'))) RETURNING id,email`,[await argon2.hash(password)]);
    await app.listen(0,'127.0.0.1');
    const url=await app.getUrl();
    const endpoint='/v1/workspace/corporate-targets';
    const call=(path:string,method='GET',body?:unknown,cookie='',requestOrigin=origin)=>fetch(url+'/api'+path,{method,redirect:'manual',headers:{Origin:requestOrigin,'Content-Type':'application/json',Cookie:cookie},body:body===undefined?undefined:JSON.stringify(body)});
    async function login(email:string){
      const res=await call('/auth/login','POST',{email,password});
      assert.equal(res.status,200,await res.clone().text());
      const cookie=res.headers.getSetCookie().find(c=>c.startsWith('sw_session='))?.split(';')[0];
      assert.ok(cookie);return cookie;
    }
    const ac=await login(admin.email),sc=await login(staff.email),fc=await login(finance.email),nc=await login(ungrouped.email);
    const target={year:2027,amount:100000000001,weights:[10,20,30,40],monthly:[[20,30,50],[25,25,50],[33.33,33.33,33.34],[10,20,70]]};
    const write=(body:unknown,cookie=ac)=>call(endpoint,'PUT',body,cookie);
    const first=await call(endpoint,'GET',undefined,ac);
    assert.equal(first.status,200);assert.deepEqual(await first.json(),[]);
    assert.equal((await call(endpoint)).status,401);
    for(const cookie of [sc,nc])assert.equal((await call(endpoint,'GET',undefined,cookie)).status,403);
    for(const cookie of [sc,fc,nc])assert.equal((await write({target,editing:false},cookie)).status,403);
    assert.equal((await call(endpoint,'PUT',{target,editing:false},ac,'https://invalid.example.test')).status,403);
    for(const invalid of [{...target,weights:[10,20,30,39]},{...target,monthly:[[20,30,49],...target.monthly.slice(1)]},{...target,amount:1.5},{...target,amount:9007199254740992},{...target,year:2100}]){
      assert.equal((await write({target:invalid,editing:false})).status,400);
    }
    const created=await write({target,editing:false});
    assert.equal(created.status,200,await created.clone().text());
    assert.deepEqual(await created.json(),[{...target,version:1}]);
    assert.equal((await write({target,editing:false})).status,409);
    const changed={...target,amount:Number.MAX_SAFE_INTEGER};
    const saved=await write({target:changed,editing:true,version:1});
    assert.equal(saved.status,200,await saved.clone().text());
    assert.deepEqual(await saved.json(),[{...changed,version:2}]);
    assert.equal((await write({target,editing:true,version:1})).status,409);
    assert.equal((await write({target,editing:true})).status,400);
    await pool.query("UPDATE access_groups SET data_scope='assigned' WHERE name='Manajer PMO'");
    assert.equal((await call(endpoint,'GET',undefined,fc)).status,403);
    assert.equal((await call('/v1/projects/portfolio-target?year=2027&month=6','GET',undefined,fc)).status,403);
    await pool.query("UPDATE access_groups SET data_scope='all' WHERE name='Manajer PMO'");
    const read=await call(endpoint,'GET',undefined,fc);
    assert.equal(read.status,200,await read.clone().text());
    assert.deepEqual(await read.json(),[{...changed,version:2}]);
    const period='/v1/projects/portfolio-target?year=2027&month=6';
    const report=await call(period,'GET',undefined,fc);
    assert.equal(report.status,200,await report.clone().text());
    assert.deepEqual(await report.json(),{period:{year:2027,month:6},target:{...changed,version:2}});
    const staffReport=await call(period,'GET',undefined,sc);
    assert.equal(staffReport.status,200,await staffReport.clone().text());
    assert.deepEqual(await staffReport.json(),{period:{year:2027,month:6},target:{...changed,version:2}});
    assert.equal((await call(endpoint,'GET',undefined,sc)).status,403);
    assert.equal((await call(period,'GET',undefined,nc)).status,403);
    const empty=await call('/v1/projects/portfolio-target?year=2028&month=1','GET',undefined,ac);
    assert.equal(empty.status,200);assert.deepEqual(await empty.json(),{period:{year:2028,month:1},target:null});
    assert.equal((await call('/v1/projects/portfolio-target','GET',undefined,ac)).status,400);
    assert.equal((await pool.query('SELECT amount FROM corporate_targets WHERE year=2027')).rows[0].amount,String(changed.amount));
    assert.equal((await pool.query("SELECT count(*)::int AS n FROM audit_logs WHERE action LIKE 'corporate_target.%' AND user_id=$1",[admin.id])).rows[0].n,2);
    await assert.rejects(pool.query('UPDATE corporate_targets SET weights=ARRAY[1000,2000,3000,3999] WHERE year=2027'),{code:'23514'});
    const {monthly,...annual}=target;
    const second=await write({target:{...annual,year:2028},editing:false});
    assert.equal(second.status,200,await second.clone().text());
    assert.equal((await second.json())[0].monthly,undefined);
  }finally{
    await app.close();await pool.end();await db.query('DROP SCHEMA '+schema+' CASCADE');await db.end();
  }
});
