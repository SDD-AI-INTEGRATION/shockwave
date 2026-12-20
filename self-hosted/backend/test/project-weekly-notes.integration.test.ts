import 'dotenv/config';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import argon2 from 'argon2';
import {Pool} from 'pg';
import {createApp} from '../src/app.js';
import {migrate} from '../src/migrate.js';

test('G5.3 weekly notes persist by UUID with baseline, existing ACL and immutable source',{skip:!process.env.DATABASE_URL},async()=>{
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
    const {rows:[admin,owner,staff,other,viewer,legacy]}=await pool.query(`INSERT INTO users(email,name,role,password_hash,access_group_id,master_unit_id) VALUES('admin@weekly.test','Admin','admin',$1,NULL,(SELECT master_unit_id FROM access_groups WHERE id=NULL)),
('owner@weekly.test','Owner','pm',$1,(SELECT id FROM access_groups WHERE name='Manajer PMO'),(SELECT master_unit_id FROM access_groups WHERE id=(SELECT id FROM access_groups WHERE name='Manajer PMO'))),
('staff@weekly.test','Staff','pm',$1,(SELECT id FROM access_groups WHERE name='Staff PMO'),(SELECT master_unit_id FROM access_groups WHERE id=(SELECT id FROM access_groups WHERE name='Staff PMO'))),
('other@weekly.test','Other','pm',$1,(SELECT id FROM access_groups WHERE name='Manajer PMO'),(SELECT master_unit_id FROM access_groups WHERE id=(SELECT id FROM access_groups WHERE name='Manajer PMO'))),
('viewer@weekly.test','Viewer','viewer',$1,(SELECT id FROM access_groups WHERE name='Manajer PMO'),(SELECT master_unit_id FROM access_groups WHERE id=(SELECT id FROM access_groups WHERE name='Manajer PMO'))),
('legacy@weekly.test','Legacy ungrouped PM','pm',$1,(SELECT id FROM access_groups WHERE name='Denied fixture'),(SELECT master_unit_id FROM access_groups WHERE id=(SELECT id FROM access_groups WHERE name='Denied fixture'))) RETURNING id,email`,[await argon2.hash(password)]);
    const {rows:[p,manual]}=await pool.query(`INSERT INTO projects(code,name,customer,manager_id,start_date,end_date)
      VALUES('W-001','Weekly Project','Client',$1,'2027-01-01','2027-12-31'),
      ('W-002','Manual Project','Client',$1,'2027-01-01','2027-12-31') RETURNING id,code`,[owner.id]);
    await pool.query('INSERT INTO project_members(project_id,user_id) VALUES($1,$2),($1,$3)',[p.id,staff.id,viewer.id]);
    await app.listen(0,'127.0.0.1');const base=await app.getUrl();
    const call=(path:string,method='GET',body?:unknown,cookie='',requestOrigin=origin)=>fetch(base+'/api'+path,{method,headers:{Origin:requestOrigin,'Content-Type':'application/json',Cookie:cookie},body:body===undefined?undefined:JSON.stringify(body)});
    async function login(email:string){const r=await call('/auth/login','POST',{email,password});assert.equal(r.status,200,await r.clone().text());return r.headers.getSetCookie().find(v=>v.startsWith('sw_session='))!.split(';')[0];}
    const [ac,oc,sc,xc,vc,lc]=await Promise.all([admin,owner,staff,other,viewer,legacy].map(u=>login(u.email)));
    const source=Array(32).fill(null);source[1]=p.code;source[2]='Weekly Project';source[31]='  Source week  ';
    const upload=(expectedSnapshotId:string|null,notes:string)=>call('/v1/projects/portfolio-snapshot','POST',{year:2027,month:6,expectedSnapshotId,rows:[{row:2,values:source.map((v,i)=>i===31?notes:v)}]},ac);
    const first=await upload(null,source[31]);assert.equal(first.status,201,await first.clone().text());
    const snapshot=(await first.json()).snapshot;
    const list=async(cookie:string)=> (await (await call('/projects','GET',undefined,cookie)).json()).projects;
    const notes=async(cookie=oc,id=p.id)=>(await list(cookie)).find((row:{id:string})=>row.id===id)?.weekly_notes;
    const blankNotes={lastWeek:'',currentWeek:''};
    const combined={name:'Combined creation QA',customer:'',pm:null,sales:'',pillar:'IT Infrastructure',status:'Aktif',start:null,end:null,value:null,resource:null,billing:'',notes:'',
      weeklyNotes:{currentWeek:'Created',weeklyBaseline:blankNotes}};
    const created=await call('/v1/projects','POST',combined,ac);
    assert.equal(created.status,201,await created.clone().text());
    const {id:combinedId}=await created.json();
    assert.deepEqual(await notes(ac,combinedId),{lastWeek:'',currentWeek:'Created'});
    const editPath='/v1/projects/'+combinedId;
    const stale=await call(editPath,'PATCH',{...combined,name:'Stale edit',weeklyNotes:{currentWeek:'New',weeklyBaseline:blankNotes}},ac);
    assert.equal(stale.status,409);
    assert.equal((await pool.query('SELECT name FROM projects WHERE id=$1',[combinedId])).rows[0].name,combined.name);
    assert.equal((await call(editPath,'PATCH',{...combined,weeklyNotes:{currentWeek:'',weeklyBaseline:{lastWeek:'',currentWeek:'Created'}}},ac)).status,200);
    assert.deepEqual(await notes(ac,combinedId),blankNotes);
    assert.equal((await call('/v1/projects','POST',{...combined,name:'Forbidden weekly creation'},sc)).status,403);
    const path='/v1/projects/'+p.id+'/weekly-notes';
    const change=(data:unknown,cookie=oc,requestOrigin=origin)=>call(path,'PATCH',data,cookie,requestOrigin);
    const initial={lastWeek:'',currentWeek:'Source week'};
    assert.deepEqual(await notes(),initial);
    assert.deepEqual(await notes(ac),initial);
    assert.deepEqual(await notes(vc),initial);
    assert.equal(await notes(sc),undefined);assert.equal(await notes(xc),undefined);
    assert.deepEqual(await notes(oc,manual.id),{lastWeek:'',currentWeek:''});
    assert.equal((await change({...initial,weeklyBaseline:initial},'')).status,401);
    for(const cookie of [sc,xc,vc])assert.equal((await change({...initial,currentWeek:'denied',weeklyBaseline:initial},cookie)).status,403);
    assert.equal((await change({currentWeek:'denied',weeklyBaseline:initial},oc,'https://invalid.example.test')).status,403);
    assert.equal((await change({currentWeek:'x'})).status,400);
    assert.equal((await change({currentWeek:'x'.repeat(16001),weeklyBaseline:initial})).status,400);
    assert.equal((await change({currentWeek:'x',weeklyBaseline:initial,name:'forged'})).status,400);
    const oldRows=(await pool.query('SELECT * FROM portfolio_snapshot_rows WHERE snapshot_id=$1',[snapshot.id])).rows;
    const oldProject=(await pool.query('SELECT * FROM projects WHERE id=$1',[p.id])).rows[0];
    const saved=await change({currentWeek:'  Current note  ',weeklyBaseline:initial});
    assert.equal(saved.status,200,await saved.clone().text());
    assert.deepEqual(await saved.json(),{lastWeek:'',currentWeek:'Current note'});
    assert.deepEqual(await notes(),{lastWeek:'',currentWeek:'Current note'});
    // Concurrent change of an untouched field is preserved. Changing a stale
    // field is rejected, including when both fields are sent by the UI.
    const merge=await change({lastWeek:'Last note',currentWeek:initial.currentWeek,weeklyBaseline:initial},ac);
    assert.equal(merge.status,200,await merge.clone().text());
    const current={lastWeek:'Last note',currentWeek:'Current note'};
    assert.deepEqual(await merge.json(),current);
    assert.equal((await change({currentWeek:'stale edit',weeklyBaseline:initial})).status,409);
    assert.deepEqual(await notes(),current);
    assert.equal((await change({...current,weeklyBaseline:current})).status,200);
    assert.equal((await pool.query("SELECT count(*)::int AS n FROM audit_logs WHERE action='project.weekly-notes.updated' AND resource_id=$1",[p.id])).rows[0].n,2);
    const cleared=await change({currentWeek:'',weeklyBaseline:current});assert.equal(cleared.status,200);
    const revision=await upload(snapshot.id,'New source note');assert.equal(revision.status,201,await revision.clone().text());
    assert.deepEqual(await notes(),{lastWeek:'Last note',currentWeek:''});
    assert.deepEqual((await pool.query('SELECT * FROM portfolio_snapshot_rows WHERE snapshot_id=$1',[snapshot.id])).rows,oldRows);
    assert.deepEqual((await pool.query('SELECT * FROM projects WHERE id=$1',[p.id])).rows[0],oldProject);
    await pool.query('UPDATE projects SET archived_at=now() WHERE id=$1',[p.id]);
    assert.equal(await notes(),undefined);
    assert.equal((await change({currentWeek:'archived',weeklyBaseline:{lastWeek:'Last note',currentWeek:''}},ac)).status,403);
    await pool.query('UPDATE projects SET archived_at=NULL WHERE id=$1',[p.id]);
    assert.deepEqual(await notes(),{lastWeek:'Last note',currentWeek:''});

    // G5.4: full authorized scope, immutable source, preview-bound transaction.
    const rollover='/v1/projects/weekly-notes/rollover';
    const preview=async(cookie=oc)=>{
      const response=await call(rollover,'GET',undefined,cookie);
      assert.equal(response.status,200,await response.clone().text());return response.json();
    };
    const apply=(token:string,cookie=oc,requestOrigin=origin)=>call(rollover,'POST',{token},cookie,requestOrigin);
    const empty=await preview();assert.equal(empty.count,0);assert.equal(empty.replaced,0);
    assert.deepEqual(await (await apply(empty.token)).json(),{count:0});
    const baseNotes={lastWeek:'Last note',currentWeek:''};
    assert.equal((await change({currentWeek:'Week A',weeklyBaseline:baseNotes})).status,200);
    const blank={lastWeek:'',currentWeek:''};
    const setNotes=(id:string,body:unknown,cookie=oc)=>call('/v1/projects/'+id+'/weekly-notes','PATCH',body,cookie);
    assert.equal((await setNotes(manual.id,{currentWeek:'Week B',weeklyBaseline:blank})).status,200);
    const {rows:[outside,archived,fallback]}=await pool.query(`INSERT INTO projects(code,name,customer,manager_id,start_date,end_date)
      VALUES('W-003','Outside Scope','Client',$2,'2027-01-01','2027-12-31'),
      ('W-004','Archived Scope','Client',$1,'2027-01-01','2027-12-31'),
      ('W-005','Fallback Scope','Client',$1,'2027-01-01','2027-12-31') RETURNING id,code`,[owner.id,other.id]);
    assert.equal((await setNotes(outside.id,{currentWeek:'Private week',weeklyBaseline:blank},xc)).status,200);
    assert.equal((await setNotes(archived.id,{currentWeek:'Archived week',weeklyBaseline:blank})).status,200);
    await pool.query('UPDATE projects SET archived_at=now() WHERE id=$1',[archived.id]);
    const fallbackValues=Array(32).fill(null);fallbackValues[1]=fallback.code;fallbackValues[2]='Fallback Scope';fallbackValues[31]='Source only';
    const imported=await call('/v1/projects/portfolio-snapshot','POST',{year:2027,month:7,expectedSnapshotId:null,rows:[{row:2,values:fallbackValues}]},ac);
    assert.equal(imported.status,201,await imported.clone().text());
    // A3: an active linked publication takes precedence over a later JSON-only
    // historical append; explicit operational notes still win.
    const active=(await imported.json()).snapshot;
    await pool.query('INSERT INTO portfolio_active_publication(singleton,snapshot_id) VALUES(true,$1)',[active.id]);
    const historicalValues=fallbackValues.slice();historicalValues[31]='Historical append must not replace active note';
    const later=await call('/v1/projects/portfolio-snapshot','POST',{year:2027,month:8,expectedSnapshotId:null,rows:[{row:2,values:historicalValues}]},ac);
    assert.equal(later.status,201,await later.clone().text());
    assert.deepEqual(await notes(oc,fallback.id),{lastWeek:'',currentWeek:'Source only'});
    assert.deepEqual(await notes(),{lastWeek:'Last note',currentWeek:'Week A'});
    const snapshotRows=(await pool.query('SELECT * FROM portfolio_snapshot_rows ORDER BY snapshot_id,source_row')).rows;
    const auditCount=async()=> (await pool.query("SELECT count(*)::int AS n FROM audit_logs WHERE action='project.weekly-notes.rolled-over'")).rows[0].n;
    assert.equal((await call(rollover)).status,401);
    for(const cookie of [sc,vc]){
      assert.equal((await call(rollover,'GET',undefined,cookie)).status,403);
      assert.equal((await apply(empty.token,cookie)).status,403);
    }
    const beforeRollover=await preview();
    assert.equal(beforeRollover.count,3);assert.equal(beforeRollover.replaced,1);
    assert.equal((await preview(ac)).count,4);
    assert.equal((await preview(xc)).count,1);
    // Ungrouped accounts must be denied even if they know a rollover token.
    assert.equal((await call(rollover,'GET',undefined,lc)).status,403);
    assert.equal((await apply(beforeRollover.token,lc)).status,403);
    assert.equal((await apply(beforeRollover.token,xc)).status,409);
    assert.equal((await apply(beforeRollover.token,oc,'https://invalid.example.test')).status,403);
    assert.equal((await apply('bad')).status,400);
    assert.equal((await call(rollover,'POST',{token:beforeRollover.token,projectIds:[outside.id]},oc)).status,400);
    assert.equal(await auditCount(),0);
    assert.equal((await change({currentWeek:'Edited after preview',weeklyBaseline:{...baseNotes,currentWeek:'Week A'}})).status,200);
    assert.equal((await apply(beforeRollover.token)).status,409);
    assert.deepEqual(await notes(oc,manual.id),{lastWeek:'',currentWeek:'Week B'});
    assert.equal(await auditCount(),0);
    const refreshed=await preview();
    assert.notEqual(refreshed.token,beforeRollover.token);
    // Two confirmations of the same preview cannot both apply.
    const [r1,r2]=await Promise.all([apply(refreshed.token),apply(refreshed.token)]);
    assert.deepEqual([r1.status,r2.status].sort(),[200,409]);
    assert.deepEqual(await (r1.ok?r1:r2).json(),{count:3});
    assert.deepEqual(await notes(),{lastWeek:'Edited after preview',currentWeek:''});
    assert.deepEqual(await notes(oc,manual.id),{lastWeek:'Week B',currentWeek:''});
    assert.deepEqual(await notes(oc,fallback.id),{lastWeek:'Source only',currentWeek:''});
    assert.deepEqual(await notes(xc,outside.id),{lastWeek:'',currentWeek:'Private week'});
    assert.equal((await pool.query('SELECT current_week FROM project_weekly_notes WHERE project_id=$1',[archived.id])).rows[0].current_week,'Archived week');
    assert.equal(await auditCount(),3);
    assert.deepEqual((await pool.query('SELECT * FROM portfolio_snapshot_rows ORDER BY snapshot_id,source_row')).rows,snapshotRows);
    const afterRollover=await preview();assert.equal(afterRollover.count,0);
    assert.deepEqual(await (await apply(afterRollover.token)).json(),{count:0});
    assert.equal(await auditCount(),3);
    const adminImpact=await preview(ac);assert.equal(adminImpact.count,1);
    assert.deepEqual(await (await apply(adminImpact.token,ac)).json(),{count:1});
    assert.equal(await auditCount(),4);
  }finally{await app.close();await pool.end();await db.query('DROP SCHEMA '+schema+' CASCADE');await db.end();}
});
