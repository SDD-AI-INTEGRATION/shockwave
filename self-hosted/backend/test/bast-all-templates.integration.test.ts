import 'dotenv/config';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import argon2 from 'argon2';
import {Pool} from 'pg';
import {createApp} from '../src/app.js';
import {bastKinds} from '../src/bast-model.js';
import {migrate} from '../src/migrate.js';

test('fresh schema migrates and all BA templates publish through the API',
 {skip:!process.env.DATABASE_URL},async()=>{
  const schema='test_'+randomUUID().replaceAll('-','');
  const db=new Pool({connectionString:process.env.DATABASE_URL});
  await db.query('CREATE SCHEMA '+schema);
  const pool=new Pool({connectionString:process.env.DATABASE_URL,options:'-c search_path='+schema+',public'});
  let app:Awaited<ReturnType<typeof createApp>>|undefined;
  try{
   await migrate(pool);
   const {rows:[scope]}=await pool.query(`SELECT count(*)::int AS missing FROM access_groups WHERE master_unit_id IS NULL`);
   assert.equal(scope.missing,0);
   const {rows:[pmo]}=await pool.query(`SELECT count(*)::int AS n FROM master_units WHERE lower(btrim(code))='pmo'`);
   assert.equal(pmo.n,1);
   const password=randomUUID()+randomUUID();
   await pool.query(`INSERT INTO users(email,name,password_hash,role) VALUES('bast-all@example.test','BAST QA',$1,'admin')`,[await argon2.hash(password)]);
   process.env.APP_ORIGIN='http://localhost:3000';
   app=await createApp(pool);await app.listen(0,'127.0.0.1');const origin=await app.getUrl();
   const call=(path:string,method='GET',body?:unknown,cookie='')=>fetch(origin+'/api'+path,{method,
    headers:{Origin:'http://localhost:3000','Content-Type':'application/json',Cookie:cookie},
    body:body===undefined?undefined:JSON.stringify(body)});
   const login=await call('/auth/login','POST',{email:'bast-all@example.test',password});
   assert.equal(login.status,200,await login.clone().text());
   const cookie=login.headers.getSetCookie().find(value=>value.startsWith('sw_session='))?.split(';')[0];assert.ok(cookie);
   const monitoring=new Set(['monitoring','monitoringTkdn']);
   const verification=new Set(['verifikasi','capaianTkdn']);
   for(const kind of bastKinds){
    const fields={work:'QA '+kind,location:'Jakarta',date:'2026-12-19',city:'Jakarta',attachments:'Bukti QA',start:'2026-12-01',end:'2026-12-19',
     customer:'Pelanggan QA',division:'TI',customerSigner:'Penanda tangan pelanggan',customerRole:'Manajer',
     provider:'Penyedia QA',providerSigner:'Penanda tangan penyedia',providerRole:'Manajer proyek',address:'Jakarta',
     spk:'SPK-QA',spkDate:'2026-12-01',pks:'PKS-QA',pksDate:'2026-12-01',ppn:'Termasuk PPN',
     commitment:'',progress:'',interim:'',final:''};
    if(monitoring.has(kind))Object.assign(fields,{commitment:'80',progress:'75',interim:'82'});
    if(verification.has(kind))Object.assign(fields,{commitment:'80',final:'84'});
    const id=randomUUID();
    const response=await call('/v1/documents/bast/'+id,'PUT',{version:0,data:{kind,projectId:'',fields,billing:[]},publish:true},cookie);
    assert.equal(response.status,200,kind+': '+await response.clone().text());
    const saved=await response.json();assert.equal(saved.data.published,true,kind);
   }
   const {rows:[stored]}=await pool.query(`SELECT count(*)::int AS n FROM workspace_documents WHERE kind='bast' AND data->>'published'='true'`);
   assert.equal(stored.n,bastKinds.length);
   // New reviewed Software forms use the existing BAST archive API and preserve their version marker.
   for(const kind of ['fsdtsd','sit','uat','golive','pir','trainingSoftware']){
     const id=randomUUID();
     const fields={work:'Review QA '+kind,location:'',date:'2026-12-30',city:'Jakarta',attachments:'',start:'',end:'',customer:'Pelanggan QA',division:'TI',customerSigner:'Pihak Pertama',customerRole:'Manajer',provider:'Penyedia QA',providerSigner:'Pihak Kedua',providerRole:'Manajer proyek',address:'',spk:'SPK-QA',spkDate:'2026-12-01',pks:'PKS-QA',pksDate:'2026-12-01',ppn:'Termasuk PPN',commitment:'',progress:'',interim:'',final:''};
     const data={kind,projectId:'',fields,billing:[],htmlData:{version:1,fields:{softwareLayout:'reviewed-v1',softwareConfirmed:'yes',softwareParticipants:'Peserta QA',softwareSupportTeam:'Tim Pendamping QA',softwareReport:'PIR QA',softwareReportIssuer:'Penerbit QA',softwareTrainingStart:'2026-12-30',softwareTrainingLocation:'Jakarta',softwareTrainer:'Trainer QA',softwareCopies:'3'},rows:{softwareActivities:[{activity:'Kegiatan QA'}]}}};
     const saved=await call('/v1/documents/bast/'+id,'PUT',{version:0,data,publish:true},cookie);
     assert.equal(saved.status,200,kind+': '+await saved.clone().text());
     const record=await saved.json();
     assert.equal(record.data.published,true);
     assert.equal(record.data.htmlData.fields.softwareLayout,'reviewed-v1');
     const {rows:[dbRow]}=await pool.query('SELECT data FROM workspace_documents WHERE id=$1',[id]);
     assert.equal(dbRow.data.htmlData.fields.softwareLayout,'reviewed-v1');
   }


   // Reviewed Managed Service uses a separate marker, as legacy records keep their original renderer.
   for(const kind of ['pekerjaan','onboarding','sla']){
     const id=randomUUID();
     const fields={work:'Managed Review QA '+kind,location:'',date:'2026-12-31',city:'Jakarta',attachments:'Bukti QA',start:'',end:'',customer:'Klien QA',customerSigner:'Ari',customerRole:'Kepala TI',division:'',provider:'Vendor QA',providerSigner:'Nina',providerRole:'Manajer Layanan',address:'',spk:'SPK-QA',spkDate:'2026-12-01',pks:'PKS-QA',pksDate:'2026-12-02',ppn:'Termasuk PPN',commitment:'',progress:'',interim:'',final:'',periodLabel:'Desember 2026'};
     const htmlData={version:1,fields:{managedLayout:'reviewed-v1',managedConfirmed:'yes',managedSt:'ST-QA',managedStDate:'2026-12-03',executionPeriod:'November - Desember 2026',copies:'3',totalSla:'99,5',finalSla:'97',evaluation:'Evaluasi QA'},rows:{managedWorkRows:[{description:'Layanan QA',result:'Hasil QA'}],staff:[{criteria:'Tenaga ahli',name:'Personel A',start:'2026-12-01'},{criteria:'Tenaga ahli',name:'Personel B',start:'2026-12-02'}]}};
     const data={kind,projectId:'',fields,billing:[],htmlData};
     const denied=await call('/v1/documents/bast/'+id,'PUT',{version:0,data:{...data,htmlData:{...htmlData,fields:{...htmlData.fields,managedConfirmed:''}}},publish:true},cookie);
     assert.equal(denied.status,400,kind);
     const saved=await call('/v1/documents/bast/'+id,'PUT',{version:0,data,publish:true},cookie);
     assert.equal(saved.status,200,kind+': '+await saved.clone().text());
     const record=await saved.json();assert.equal(record.data.published,true);assert.deepEqual(record.data.htmlData,htmlData);
     const {rows:[dbRow]}=await pool.query('SELECT data FROM workspace_documents WHERE id=$1',[id]);assert.deepEqual(dbRow.data.htmlData,htmlData);
   }

   for(const kind of ['verifikasi','capaianTkdn','monitoring','monitoringTkdn']){
     const id=randomUUID();
     const fields={work:'Review PDN TKDN '+kind,location:'Kantor QA',date:'2026-12-31',city:'Jakarta',attachments:'Lampiran QA',start:'',end:'',customer:'',customerSigner:'',customerRole:'',division:'',provider:'Penyedia QA',providerSigner:'Nina',providerRole:'Manajer Layanan',address:'Alamat QA',spk:'SPK-QA',spkDate:'2026-12-01',pks:'PKS-QA',pksDate:'2026-12-02',ppn:'Termasuk PPN',commitment:'40',progress:'70',interim:'35',final:'50',periodLabel:'Desember 2026'};
     const htmlData={version:1,fields:{complianceLayout:'reviewed-v1',complianceConfirmed:'yes',achievement:'45'},rows:{}};
     const data={kind,projectId:'',fields,billing:[],htmlData};
     const denied=await call('/v1/documents/bast/'+id,'PUT',{version:0,data:{...data,htmlData:{...htmlData,fields:{...htmlData.fields,complianceConfirmed:''}}},publish:true},cookie);assert.equal(denied.status,400,kind);
     const saved=await call('/v1/documents/bast/'+id,'PUT',{version:0,data,publish:true},cookie);assert.equal(saved.status,200,kind+': '+await saved.clone().text());const record=await saved.json();assert.equal(record.data.published,true);assert.deepEqual(record.data.htmlData,htmlData);
     const {rows:[dbRow]}=await pool.query('SELECT data FROM workspace_documents WHERE id=$1',[id]);assert.deepEqual(dbRow.data.htmlData,htmlData);
   }
  }finally{if(app)await app.close();await pool.end();await db.query('DROP SCHEMA '+schema+' CASCADE');await db.end()}
 });
