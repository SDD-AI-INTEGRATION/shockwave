import 'dotenv/config';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {test} from 'node:test';
import argon2 from 'argon2';
import {Pool} from 'pg';
import {createApp} from '../src/app.js';
import {migrate} from '../src/migrate.js';
import {balancedWeights,riskDate} from '../src/document-workflow.js';

test('Document workflow validates date and WBS allocation',()=>{
  for(const w of [[60,39.99],[60,40.01],['',100],[101,-1],[]])assert.equal(balancedWeights({phases:[{items:w.map(w=>({w}))}]}),false);
  assert.equal(balancedWeights({phases:[{items:[{w:33.33},{w:'33,33'},{w:33.34}]}]}),true);
  assert.throws(()=>riskDate('2026-02-30'));
  assert.deepEqual(riskDate('2027-12-01'),{year:2027,roman:'XII'});
});
test('Workflow document master references, server numbering, histories and ACL', {skip:!process.env.DATABASE_URL},async()=>{
 const schema='test_'+randomUUID().replaceAll('-','');
 const db=new Pool({connectionString:process.env.DATABASE_URL});await db.query('CREATE SCHEMA '+schema);
 const pool=new Pool({connectionString:process.env.DATABASE_URL,options:'-c search_path='+schema+',public'});
 const origin='http://localhost:3000';process.env.APP_ORIGIN=origin;const app=await createApp(pool);
 try{
  await migrate(pool);const password=randomUUID();
  const {rows:[admin,staff,other]}=await pool.query(`INSERT INTO users(email,name,role,password_hash,access_group_id,master_unit_id) VALUES('admin@workflow.test','Admin','admin',$1,NULL,(SELECT master_unit_id FROM access_groups WHERE id=NULL)),
('staff@workflow.test','Staff','pm',$1,(SELECT id FROM access_groups WHERE name='Staff PMO'),(SELECT master_unit_id FROM access_groups WHERE id=(SELECT id FROM access_groups WHERE name='Staff PMO'))),
('other@workflow.test','Other','pm',$1,(SELECT id FROM access_groups WHERE name='Manajer PMO'),(SELECT master_unit_id FROM access_groups WHERE id=(SELECT id FROM access_groups WHERE name='Manajer PMO'))) RETURNING id,email`,[await argon2.hash(password)]);
  const {rows:[project]}=await pool.query("INSERT INTO projects(code,name,customer,manager_id,start_date,end_date) VALUES('WF001','Workflow project','Client',$1,'2027-01-01','2027-12-31') RETURNING id",[staff.id]);
  const {rows:[pm]}=await pool.query("INSERT INTO master_entries(kind,name) VALUES('pm','Master PM') RETURNING id");
  await app.listen(0,'127.0.0.1');const url=await app.getUrl();
  const call=(path:string,method='GET',body?:unknown,cookie='',requestOrigin=origin)=>fetch(url+'/api'+path,{method,headers:{Origin:requestOrigin,'Content-Type':'application/json',Cookie:cookie},body:body===undefined?undefined:JSON.stringify(body)});
  async function login(email:string){const r=await call('/auth/login','POST',{email,password});assert.equal(r.status,200,await r.clone().text());const c=r.headers.getSetCookie().find(v=>v.startsWith('sw_session='))?.split(';')[0];assert.ok(c);return c}
  const ac=await login(admin.email),sc=await login(staff.email),oc=await login(other.email);
   const staffProfile=await (await call('/auth/me','GET',undefined,sc)).json();
   const {rows:[staffDepartment]}=await pool.query('SELECT d.name FROM users u JOIN master_units d ON d.id=u.master_unit_id WHERE u.id=$1',[staff.id]);
   assert.ok(staffDepartment?.name);assert.equal(staffProfile.user.department_name,staffDepartment.name);
   assert.equal((await (await call('/auth/me','GET',undefined,ac)).json()).user.department_name,null);
   // Identity is admin-only, validated, persisted across logins, and independent of logo branding.
   const identityPath='/auth/document-identity';
   const blankIdentity={companyName:'',companyAddress:'',companyEmail:'',description:''};
   const identity={companyName:'Contoh QA',companyAddress:'Alamat fiktif',companyEmail:'qa@example.test',description:'Contoh pengujian'};
   assert.equal((await call(identityPath,'GET',undefined,sc)).status,403);
   assert.equal((await call(identityPath,'PATCH',identity,sc)).status,403);
   assert.equal((await call(identityPath,'PATCH',{...identity,companyEmail:'invalid'},ac)).status,400);
   const defaultIdentity={"companyName":"PT Swadharma Duta Data","companyAddress":"Jl. Dewi Sartika No. 262, Cawang, Kramat Jati, Jakarta Timur, DKI Jakarta 13630, Indonesia","companyEmail":"contact@swadharma.com","description":"Penyedia solusi dan layanan teknologi informasi."};
   assert.deepEqual(await (await call(identityPath,'GET',undefined,ac)).json(),defaultIdentity);
   const defaultSeed=await readFile(new URL('../../database/036-default-document-identity.sql',import.meta.url),'utf8');
   assert.equal((await call(identityPath,'PATCH',blankIdentity,ac)).status,200);
   await pool.query(defaultSeed);
   assert.deepEqual(await (await call(identityPath,'GET',undefined,ac)).json(),defaultIdentity);
   assert.equal((await call(identityPath,'PATCH',identity,ac)).status,200);
   assert.deepEqual(await (await call(identityPath,'GET',undefined,ac)).json(),identity);
   const otherAdminCookie=await login(admin.email);
   assert.deepEqual(await (await call(identityPath,'GET',undefined,otherAdminCookie)).json(),identity);
   // Reapplying the seed must not overwrite a partially or fully customized record.
   await pool.query(defaultSeed);
   assert.deepEqual(await (await call(identityPath,'GET',undefined,ac)).json(),identity);
   const partialIdentity={...blankIdentity,companyName:'Nama khusus'};
   assert.equal((await call(identityPath,'PATCH',partialIdentity,ac)).status,200);
   await pool.query(defaultSeed);
   assert.deepEqual(await (await call(identityPath,'GET',undefined,ac)).json(),partialIdentity);
   const branding=await (await call('/auth/workspace-preferences','GET',undefined,ac)).json();
   assert.equal(branding.documentBranding.global,'');assert.deepEqual(branding.documentBranding.menus,{});
  const path=(kind:string,id:string)=>'/v1/documents/'+kind+'/'+id;
  const save=(kind:string,id:string,version:number,data:unknown,cookie=ac,publish=false)=>call(path(kind,id),'PUT',{version,data,publish},cookie);
  const risk=randomUUID(),riskData={projectId:project.id,fields:{date:'2027-06-01',authorId:admin.id,author:'Spoof',projectName:'Spoof'},risks:[]};
  assert.equal((await save('risk',risk,0,{...riskData,projectId:''})).status,400);
  assert.equal((await save('risk',risk,0,{...riskData,fields:{date:'2027-02-30'}})).status,400);
  assert.equal((await save('risk',risk,0,riskData,oc)).status,403);
  const created=await save('risk',risk,0,riskData);assert.equal(created.status,200,await created.clone().text());const first=await created.json();
  assert.equal(first.data.fields.number,undefined);assert.equal(first.data.fields.author,'Admin');assert.equal(first.data.fields.projectName,'Workflow project');
  const revised=await save('risk',risk,1,{...first.data,fields:{...first.data.fields,number:'fake',date:'2027-07-01'}});assert.equal(revised.status,200,await revised.clone().text());assert.equal((await revised.json()).data.fields.number,first.data.fields.number);
  assert.equal((await save('risk',risk,1,riskData)).status,409);
  const revisions=await call(path('risk',risk)+'/revisions','GET',undefined,ac);assert.equal(revisions.status,200,await revisions.clone().text());assert.deepEqual((await revisions.json()).map((r:{version:number})=>r.version),[2,1]);
  assert.equal((await call(path('risk',risk)+'/revisions','GET',undefined,oc)).status,404);
  assert.equal((await call(path('risk',risk),'DELETE',undefined,ac)).status,200);
  assert.equal((await save('risk',risk,0,riskData)).status,409);
  const nextId=randomUUID();const next=await save('risk',nextId,0,riskData);assert.equal(next.status,200);assert.equal((await next.json()).data.fields.number,undefined);
   const issuedRisk=await save('risk',nextId,1,{...riskData,risks:[{id:randomUUID(),description:'Risiko uji',impacts:['Jadwal'],severity:'Sedang',probability:'Rendah',response:'Mitigasi'}]},ac,true);assert.equal(issuedRisk.status,200,await issuedRisk.clone().text());assert.equal((await issuedRisk.json()).data.fields.number,'001/PR/PMO-SDD/VI/2027');
  const assignment=randomUUID(),fields={pmId:pm.id,pm:'Spoof',classification:'Small',date:'2027-06-01',numberMode:'Otomatis'};
  const issued=await save('assignment',assignment,0,{projectId:project.id,fields},ac,true);assert.equal(issued.status,200,await issued.clone().text());const letter=await issued.json();
  assert.equal(letter.data.fields.pm,'Master PM');assert.equal(letter.data.fields.projectNo,'WF001');assert.equal(letter.data.fields.customer,'Client');assert.equal(letter.data.fields.issued,'true');
  assert.equal((await save('assignment',assignment,1,letter.data)).status,409);
  assert.equal((await save('operations',project.id,0,{phases:[{items:[{w:99}]}]})).status,400);
  const plan=await save('operations',project.id,0,{phases:[{items:[{w:100}]}]});assert.equal(plan.status,200,await plan.clone().text());
  const mom=randomUUID(),momData={projectId:project.id,fields:{purpose:'QA',attendeesInternal:'Internal',attendeesCustomer:'Customer'},photos:[],signatures:{}};
  assert.equal((await save('mom',mom,0,momData)).status,200);
  assert.equal((await call(path('mom',mom),'PUT',{version:1,data:momData},ac,'https://invalid.example.test')).status,403);
  const mh=await call(path('mom',mom)+'/revisions','GET',undefined,ac);
  assert.equal(mh.status,200,await mh.clone().text());
  const [revision]=await mh.json();
  assert.equal(revision.content.fields.attendeesCustomer,'Customer');
  const {rows:[canonical]}=await pool.query('SELECT data::text AS payload FROM workspace_documents WHERE kind=$1 AND id=$2',['mom',mom]);
  assert.equal(revision.content_hash,createHash('sha256').update(canonical.payload,'utf8').digest('hex'));
  // Replay the migration against existing records inside a rollback-only transaction
  // under a search_path that excludes extensions installed in other schemas.
  const client=await pool.connect();
  try{
    await client.query('BEGIN');
    await client.query('SET LOCAL search_path TO '+schema+',pg_catalog');
    await client.query('DROP TABLE workspace_document_revisions,risk_document_sequences');
    const migration=await readFile(new URL('../../database/013-document-workflow.sql',import.meta.url),'utf8');
    await client.query(migration);
    const {rows:[baseline]}=await client.query("SELECT event,content_hash,content FROM workspace_document_revisions WHERE kind='mom' AND document_id=$1",[mom]);
    assert.equal(baseline.event,'baseline');assert.equal(baseline.content_hash,revision.content_hash);assert.equal(baseline.content,null);
  }finally{await client.query('ROLLBACK');client.release()}
  assert.equal((await pool.query("SELECT count(*)::int AS n FROM audit_logs WHERE action='workspace.risk.deleted'")).rows[0].n,1);
 }finally{await app.close();await pool.end();await db.query('DROP SCHEMA '+schema+' CASCADE');await db.end()}
});
