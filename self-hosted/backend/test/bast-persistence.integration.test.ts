import 'dotenv/config';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {test} from 'node:test';
import argon2 from 'argon2';
import {Pool} from 'pg';
import {createApp} from '../src/app.js';
import {migrate} from '../src/migrate.js';
import {validateSitesBast} from '../src/sites-bast.js';
import {bastKinds} from '../src/bast-model.js';
const fields={work:'BAST QA',location:'Jakarta',date:'2027-06-01',city:'Jakarta',attachments:'Report',start:'2027-01-01',end:'2027-06-01',
 customer:'Client',division:'IT',customerSigner:'Client signer',customerRole:'Manager',provider:'Provider',providerSigner:'PM',providerRole:'Project Manager',address:'Office',
 spk:'SPK-QA',spkDate:'2027-01-01',pks:'PKS-QA',pksDate:'2027-01-01',ppn:'Termasuk PPN',commitment:'80',progress:'75',interim:'82,5',final:'84'};
const billing=[{id:randomUUID(),document:'BAST',description:'QA',amount:'145.000.000'}];
const draft={kind:'pekerjaan',projectId:'',fields,billing};
test('BAST validation rejects invalid dates, duplicate rows, decimals, limits and extra payload',()=>{
 assert.deepEqual(validateSitesBast(draft),draft);
 // BA Ceklis signatureDate was introduced after existing drafts had been persisted.
 // Ceklis does not support billing; never reuse the work-handover fixture's invoice.
 const checklistDraft={...draft,kind:'ceklis',billing:[]};
 assert.deepEqual(validateSitesBast(checklistDraft),checklistDraft);
 assert.equal(validateSitesBast({...checklistDraft,fields:{...fields,signatureDate:'2027-06-01'}}).fields.signatureDate,'2027-06-01');
 assert.throws(()=>validateSitesBast({...checklistDraft,fields:{...fields,signatureDate:'2027-02-30'}}));
 assert.deepEqual(validateSitesBast({...draft,showLogo:false}),{...draft,showLogo:false});
 assert.throws(()=>validateSitesBast({...draft,showLogo:'false'}));
 for(const data of [
   {...draft,fields:{...fields,date:'2027-02-30'}},
   {...draft,fields:{...fields,end:'2026-01-01'}},
   {...draft,fields:{...fields,final:'100,01'}},
   {...draft,fields:{...fields,ppn:'unsupported'}},
   {...draft,billing:[{...billing[0],amount:'1,25'}]},
   {...draft,billing:[{...billing[0],amount:'1.000.000.000.000'}]},
   {...draft,billing:[billing[0],billing[0]]},
   {...draft,kind:'monitoring'},
   {...draft,attachment:'unsupported'}
 ])assert.throws(()=>validateSitesBast(data));
 for(const kind of ['monitoring','verifikasi'])assert.equal(validateSitesBast({...draft,kind,billing:[]}).kind,kind);
});
test('BAST HTML workspace data is additive, bounded and survives current API validation',()=>{
 const source={version:1 as const,fields:{scope:'Network QA',outcome:'Berhasil GO-LIVE'},rows:{
   sitTests:[{module:'Integrasi',no:'1',type:'Positif',script:'Pengujian contoh',status:'OK'}],
 }};
 const data={...draft,kind:'sit',billing:[],htmlData:source};
 assert.deepEqual(validateSitesBast(data),data);
 assert.deepEqual(validateSitesBast({...data,htmlData:undefined}),{...data,htmlData:undefined});
 assert.throws(()=>validateSitesBast({...data,htmlData:{...source,version:2}}));
 assert.throws(()=>validateSitesBast({...data,htmlData:{...source,fields:{'bad-key':'value'}}}));
 assert.throws(()=>validateSitesBast({...data,htmlData:{...source,fields:{scope:'X'.repeat(3001)}}}));
 assert.throws(()=>validateSitesBast({...data,htmlData:{...source,rows:{sitTests:Array.from({length:351},()=>({status:'OK'}))}}}));
});
test('reference BA tables accept valid blank structures and reject malformed row shapes',()=>{
 const valid={...draft,kind:'onboarding',fields:{...fields,tableRows:'1 | Posisi Contoh | Tenaga Ahli Contoh | 2026-12-01',additionalSigners:''},billing:[]};
 assert.equal(validateSitesBast(valid,true).kind,'onboarding');
 assert.throws(()=>validateSitesBast({...valid,fields:{...valid.fields,tableRows:'1 | Posisi Contoh | Kurang Kolom'}},true));
 assert.throws(()=>validateSitesBast({...valid,fields:{...valid.fields,tableRows:'1 | A | B | C\n'.repeat(351)}},true));
 const sit={...valid,kind:'sit',fields:{...valid.fields,tableRows:'1 | Positif | Tes contoh | OK'}};
 assert.equal(validateSitesBast(sit,true).kind,'sit');
 // SIT now supports module-grouped 5-column rows; six columns are invalid.
 const grouped={...sit,fields:{...sit.fields,tableRows:'Modul A | 1 | Positif | Tes contoh | OK'}};
 assert.equal(validateSitesBast(grouped,true).kind,'sit');
 const malformed={...sit,fields:{...sit.fields,tableRows:'Modul A | 1 | Positif | Tes contoh | OK | Tambahan'}};
 assert.throws(()=>validateSitesBast(malformed,true));
});

test('all 22 BA templates publish with fields relevant to their form',()=>{
 const work=new Set(['pekerjaan','bast1','bast2','parsial','manualBook','laporan100','onboarding']);
 const monitoring=new Set(['monitoring','monitoringTkdn']);
 const verification=new Set(['verifikasi','capaianTkdn']);
 assert.equal(bastKinds.length,22);
 for(const kind of bastKinds){
  const relevant={...fields,commitment:'',progress:'',interim:'',final:''};
  if(monitoring.has(kind))Object.assign(relevant,{commitment:'80',progress:'75',interim:'82,5'});
  if(verification.has(kind))Object.assign(relevant,{commitment:'80',final:'84'});
  const data={...draft,kind,fields:relevant,billing:[]};
  assert.deepEqual(validateSitesBast(data,true),data,kind);
  const required=work.has(kind)?'customer':monitoring.has(kind)||verification.has(kind)?'commitment':'providerSigner';
  assert.throws(()=>validateSitesBast({...data,fields:{...relevant,[required]:''}},true),undefined,kind);
 }
});
test('BAST persistence: three templates, project and menu isolation, conflict, audit and revision history', {skip:!process.env.DATABASE_URL},async()=>{
 const schema='test_'+randomUUID().replaceAll('-','');
 const db=new Pool({connectionString:process.env.DATABASE_URL});await db.query('CREATE SCHEMA '+schema);
 const pool=new Pool({connectionString:process.env.DATABASE_URL,options:'-c search_path='+schema+',public'});
 const origin='http://localhost:3000';process.env.APP_ORIGIN=origin;const app=await createApp(pool);
 try{
  await migrate(pool);
  const password=randomUUID();
  const {rows:[readerGroup,blockedGroup]}=await pool.query("INSERT INTO access_groups(name,menus,can_edit,can_approve,master_unit_id) VALUES('BAST reader',ARRAY['bast'],false,false,(SELECT id FROM master_units WHERE code='PMO')),('BAST blocked',ARRAY['projects'],true,false,(SELECT id FROM master_units WHERE code='PMO')) RETURNING id");
  const {rows:[admin,staff,other,reader,blocked]}=await pool.query(`INSERT INTO users(email,name,role,password_hash,access_group_id,master_unit_id) VALUES('admin@bast.test','Admin','admin',$1,NULL,(SELECT master_unit_id FROM access_groups WHERE id=NULL)),
('staff@bast.test','Staff','pm',$1,(SELECT id FROM access_groups WHERE name='Staff PMO'),(SELECT master_unit_id FROM access_groups WHERE id=(SELECT id FROM access_groups WHERE name='Staff PMO'))),
('other@bast.test','Other','pm',$1,(SELECT id FROM access_groups WHERE name='Staff PMO'),(SELECT master_unit_id FROM access_groups WHERE id=(SELECT id FROM access_groups WHERE name='Staff PMO'))),
('reader@bast.test','Reader','pm',$1,$2,(SELECT master_unit_id FROM access_groups WHERE id=$2)),
('blocked@bast.test','Blocked','pm',$1,$3,(SELECT master_unit_id FROM access_groups WHERE id=$3))
   RETURNING id,email`,[await argon2.hash(password),readerGroup.id,blockedGroup.id]);
  const {rows:[project,hidden]}=await pool.query("INSERT INTO projects(code,name,customer,manager_id,start_date,end_date) VALUES('B001','Visible','Client',$1,'2027-01-01','2027-12-31'),('B002','Hidden','Other',$2,'2027-01-01','2027-12-31') RETURNING id",[staff.id,other.id]);
  await pool.query('INSERT INTO project_members(project_id,user_id) VALUES($1,$2),($1,$3)',[project.id,reader.id,blocked.id]);
  await pool.query('INSERT INTO project_members(project_id,user_id) VALUES($1,$2)',[project.id,staff.id]);
  await app.listen(0,'127.0.0.1');const url=await app.getUrl();
  const call=(path:string,method='GET',body?:unknown,cookie='',requestOrigin=origin)=>fetch(url+'/api'+path,{method,headers:{Origin:requestOrigin,'Content-Type':'application/json',Cookie:cookie},body:body===undefined?undefined:JSON.stringify(body)});
  async function login(email:string){const r=await call('/auth/login','POST',{email,password});assert.equal(r.status,200,await r.clone().text());const cookie=r.headers.getSetCookie().find(v=>v.startsWith('sw_session='))?.split(';')[0];assert.ok(cookie);return cookie}
  const ac=await login(admin.email),sc=await login(staff.email),oc=await login(other.email),rc=await login(reader.email),bc=await login(blocked.email);
  const endpoint='/v1/documents/bast', path=(id:string)=>endpoint+'/'+id;
  const save=(id:string,version:number,data:unknown,cookie=sc,publish=false)=>call(path(id),'PUT',{version,data,publish},cookie);
  assert.equal((await call(endpoint)).status,401);
  assert.equal((await call(endpoint,'GET',undefined,bc)).status,403);
  const ids:string[]=[];
  for(const kind of ['pekerjaan','monitoring','verifikasi']){
   const id=randomUUID();ids.push(id);const data={...draft,kind,projectId:project.id,billing:kind==='pekerjaan'?billing:[]};
   const result=await save(id,0,data);assert.equal(result.status,200,await result.clone().text());const row=await result.json();assert.equal(row.version,1);assert.deepEqual(row.data,data);
   assert.equal((await save(id,0,data)).status,409);
   assert.equal((await save(id,1,data,rc)).status,403);
   assert.equal((await save(id,1,data,bc)).status,403);
   assert.equal((await call(path(id),'GET',undefined,oc)).status,404);
   assert.equal((await call(path(id)+'/revisions','GET',undefined,oc)).status,404);
   assert.equal((await call(path(id),'GET',undefined,rc)).status,200);
   const history=await call(path(id)+'/revisions','GET',undefined,rc);assert.equal(history.status,200,await history.clone().text());const [entry]=await history.json();assert.deepEqual(entry.content,data);
   const {rows:[stored]}=await pool.query("SELECT data::text AS payload FROM workspace_documents WHERE kind='bast' AND id=$1",[id]);
   assert.equal(entry.content_hash,createHash('sha256').update(stored.payload,'utf8').digest('hex'));
   assert.equal((await save(id,1,{...data,kind:kind==='monitoring'?'verifikasi':'monitoring',billing:[]})).status,409);
   assert.equal((await save(id,1,{...data,projectId:hidden.id},ac)).status,409);
   assert.equal((await call(path(id),'PUT',{version:1,data},sc,'https://invalid.example.test')).status,403);
  }
  const linked={...draft,projectId:project.id};
  const updated=await save(ids[0],1,{...linked,fields:{...fields,work:'Revised QA'}});assert.equal(updated.status,200,await updated.clone().text());assert.equal((await updated.json()).version,2);
  const history=await call(path(ids[0])+'/revisions','GET',undefined,sc);assert.deepEqual((await history.json()).map((r:{version:number})=>r.version),[2,1]);
  const personal=randomUUID();assert.equal((await save(personal,0,draft)).status,200);
  assert.equal((await call(path(personal),'GET',undefined,oc)).status,404);
  assert.equal((await save(personal,1,linked)).status,409);
  assert.equal((await call(path(personal),'DELETE',undefined,sc)).status,200);
  assert.equal((await save(personal,0,draft)).status,409);
  assert.equal((await call(path(personal)+'/revisions','GET',undefined,ac)).status,404);
  const visible=await call(endpoint,'GET',undefined,rc);assert.equal((await visible.json()).length,3);
  const unrelated=await call(endpoint,'GET',undefined,oc);assert.deepEqual(await unrelated.json(),[]);
  assert.equal((await pool.query("SELECT count(*)::int AS n FROM audit_logs WHERE action='workspace.bast.saved'")).rows[0].n,5);
  assert.equal((await pool.query("SELECT count(*)::int AS n FROM audit_logs WHERE action='workspace.bast.deleted'")).rows[0].n,1);
  assert.equal((await pool.query("SELECT count(*)::int AS n FROM workspace_document_revisions WHERE kind='bast' AND document_id=$1 AND content IS NOT NULL",[personal])).rows[0].n,0);
  assert.equal((await save(ids[0],2,{...linked,fields:{...fields,providerSigner:''}},sc,true)).status,400);
  for(const [i,kind] of ['pekerjaan','monitoring','verifikasi'].entries()){
   const id=ids[i],version=i===0?2:1;
   const data={...linked,kind,billing:kind==='pekerjaan'?billing:[]};
   const issued=await save(id,version,data,sc,true);
   assert.equal(issued.status,200,await issued.clone().text());
   const published=await issued.json();
   assert.equal(published.data.published,true);assert.equal(published.data.logo,'/brand/sdd.png');
   assert.equal((await save(id,version+1,data)).status,409);
   const revisions=await call(path(id)+'/revisions','GET',undefined,rc);
   assert.equal((await revisions.json())[0].event,'published');
   assert.equal((await call(path(id),'DELETE',{version},sc)).status,409);
  }
  assert.equal((await call(path(ids[0]),'DELETE',{version:3},rc)).status,403);
  assert.equal((await call(path(ids[0]),'DELETE',{version:3},sc)).status,200);
  assert.equal((await call(path(ids[0]),'GET',undefined,sc)).status,404);
 }finally{await app.close();await pool.end();await db.query('DROP SCHEMA '+schema+' CASCADE');await db.end()}
});

test('reviewed Software BA validates six templates and requires factual confirmation',()=>{
 const base={...fields,attachments:'',start:'',end:'',commitment:'',progress:'',interim:'',final:''};
 for(const kind of ['fsdtsd','sit','uat','golive','pir','trainingSoftware']){
  const payload={kind,projectId:'',fields:base,billing:[],htmlData:{version:1,fields:{softwareLayout:'reviewed-v1',softwareConfirmed:'yes',softwareParticipants:'Tim QA',softwareSupportTeam:'Tim Pendamping',softwareReport:'PIR QA',softwareReportIssuer:'Penerbit QA',softwareTrainingStart:'2027-06-01',softwareTrainingLocation:'Jakarta',softwareTrainer:'Trainer QA',softwareCopies:'3'},rows:{softwareActivities:[{activity:'Kegiatan QA'}]}}};
  assert.equal(validateSitesBast(payload,true).kind,kind);
  assert.throws(()=>validateSitesBast({...payload,htmlData:{...payload.htmlData,fields:{...payload.htmlData.fields,softwareConfirmed:''}}},true),undefined,kind);
  assert.equal(validateSitesBast({...payload,htmlData:{...payload.htmlData,fields:{...payload.htmlData.fields,softwareConfirmed:''}}}).kind,kind);
 }
});


test('reviewed Managed Service preserves independent fields and rejects invalid publication',()=>{
 const base={...fields,periodLabel:'Desember 2026',commitment:'',progress:'',interim:'',final:'',start:'',end:''};
 for(const kind of ['pekerjaan','onboarding','sla']){
  const extra={managedLayout:'reviewed-v1',managedConfirmed:'yes',managedSt:'ST-QA',managedStDate:'2027-01-01',executionPeriod:'November 2026',copies:'3',totalSla:'99,5',finalSla:'97',evaluation:'Evaluasi QA'};
  const rows={managedWorkRows:[{description:'Uraian QA',result:'Hasil QA'}],staff:[{criteria:'Tenaga Ahli',name:'Ari',start:'2027-01-01'},{criteria:'Tenaga Ahli',name:'Nina',start:'2027-01-02'}]};
  const data={kind,projectId:'',fields:base,billing:[],htmlData:{version:1,fields:extra,rows}};
  assert.equal(validateSitesBast(data,true).kind,kind);
  const changed=(more:Record<string,string>)=>({...data,htmlData:{...data.htmlData,fields:{...extra,...more}}});
  assert.throws(()=>validateSitesBast(changed({managedConfirmed:''}),true));
  assert.equal(validateSitesBast(changed({managedConfirmed:''})).kind,kind);
  assert.throws(()=>validateSitesBast(changed({managedStDate:''}),true));
  assert.throws(()=>validateSitesBast({...data,fields:{...base,customerSigner:''}},true));
  if(kind==='pekerjaan'){
   assert.throws(()=>validateSitesBast(changed({copies:'0'}),true));
   assert.throws(()=>validateSitesBast(changed({executionPeriod:''}),true));
   assert.throws(()=>validateSitesBast({...data,htmlData:{...data.htmlData,rows:{...rows,managedWorkRows:[]}}},true));
  }else if(kind==='onboarding'){
   assert.throws(()=>validateSitesBast({...data,htmlData:{...data.htmlData,rows:{...rows,staff:[rows.staff[0],rows.staff[0]]}}},true));
   assert.throws(()=>validateSitesBast({...data,htmlData:{...data.htmlData,rows:{...rows,staff:[{...rows.staff[0],start:'2027-02-30'}]}}},true));
  }else{
   assert.throws(()=>validateSitesBast(changed({totalSla:'101'}),true));
   assert.throws(()=>validateSitesBast(changed({finalSla:''}),true));
   assert.equal(validateSitesBast(data,true).htmlData?.fields.finalSla,'97');
  }
 }
});

test('reviewed PDN/TKDN requires current data and handles zero commitment',()=>{
 for(const kind of ['verifikasi','capaianTkdn','monitoring','monitoringTkdn']){
  const base={...fields,periodLabel:'Desember 2026',commitment:'40',progress:'70',interim:'35',final:'50'};
  const extra={complianceLayout:'reviewed-v1',complianceConfirmed:'yes',achievement:'45'};
  const data={kind,projectId:'',fields:base,billing:[],htmlData:{version:1,fields:extra,rows:{}}};
  assert.equal(validateSitesBast(data,true).kind,kind);
  assert.throws(()=>validateSitesBast({...data,fields:{...base,location:''}},true));
  assert.throws(()=>validateSitesBast({...data,htmlData:{...data.htmlData,fields:{...extra,complianceConfirmed:''}}},true));
  assert.equal(validateSitesBast({...data,htmlData:{...data.htmlData,fields:{...extra,complianceConfirmed:''}}}).kind,kind);
  if(kind==='verifikasi'){assert.throws(()=>validateSitesBast({...data,htmlData:{...data.htmlData,fields:{...extra,achievement:'101'}}},true));assert.throws(()=>validateSitesBast({...data,fields:{...base,spkDate:''}},true));}
  if(kind==='capaianTkdn'){assert.throws(()=>validateSitesBast({...data,fields:{...base,commitment:'0'}},true));assert.equal(validateSitesBast({...data,fields:{...base,commitment:'0'},htmlData:{...data.htmlData,fields:{...extra,tkdnZeroComparison:'Komitmen nol; perbandingan relatif tidak berlaku.'}}},true).kind,kind);}
 }
});
