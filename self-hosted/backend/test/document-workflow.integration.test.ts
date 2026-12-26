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
  // Existing author visibility stays identical, but names, titles and department metadata are canonical.
  const adminDirectory=await call('/v1/document-directory','GET',undefined,ac);
  assert.equal(adminDirectory.status,200,await adminDirectory.clone().text());
  const staffAuthor=(await adminDirectory.json())[0].authors.find((person:{id:string})=>person.id===staff.id);
  assert.deepEqual(staffAuthor,{id:staff.id,name:'Staff',title:'Staff PMO',department:staffDepartment.name});
  const staffDirectory=await call('/v1/document-directory','GET',undefined,sc);
  assert.equal(staffDirectory.status,200,await staffDirectory.clone().text());
  assert.deepEqual((await staffDirectory.json())[0].authors,[staffAuthor]);
  const authorRiskId=randomUUID();
  const authored=await save('risk',authorRiskId,0,{...riskData,fields:{...riskData.fields,authorId:staff.id,author:'Spoof',authorTitle:'Spoof role',authorDepartment:'Spoof department',place:'Jakarta'}});
  assert.equal(authored.status,200,await authored.clone().text());
  const authoredData=(await authored.json()).data;
  assert.deepEqual({author:authoredData.fields.author,title:authoredData.fields.authorTitle,department:authoredData.fields.authorDepartment,place:authoredData.fields.place},{author:'Staff',title:'Staff PMO',department:staffDepartment.name,place:'Jakarta'});
  assert.equal((await call(path('risk',authorRiskId),'GET',undefined,ac)).status,200);
  assert.equal((await save('risk',randomUUID(),0,{...riskData,fields:{...riskData.fields,authorId:admin.id}},sc)).status,403);
  assert.equal(first.data.fields.place,undefined,'old risk drafts need no place');
  // Scoped PM default lookup and persistence do not expand the global author directory.
  const {rows:[pmProject]}=await pool.query("INSERT INTO projects(code,name,customer,manager_id,start_date,end_date) VALUES('WF-PM','Scoped PM project','Client',$1,'2027-01-01','2027-12-31') RETURNING id",[other.id]);
  await pool.query('INSERT INTO project_members(project_id,user_id) VALUES($1,$2)',[pmProject.id,staff.id]);
  const scopedDirectory=await call('/v1/document-directory?riskProjectId='+pmProject.id,'GET',undefined,sc);
  assert.equal(scopedDirectory.status,200,await scopedDirectory.clone().text());
  const scoped=(await scopedDirectory.json())[0];
  assert.deepEqual(scoped.authors,[staffAuthor]);assert.equal(scoped.riskProjectAuthor.id,other.id);
  const initiallyHidden=await call('/v1/document-directory?riskProjectId='+pmProject.id,'GET',undefined,oc);
  // Actor Other may own the project but the scoped caller cannot query arbitrary unrelated PMs.
  const staffScopedId=randomUUID();
  const scopedRisk={projectId:pmProject.id,fields:{date:'2027-06-01',authorMode:'project-pm',authorId:admin.id,author:'Spoof',numberMode:'Manual',number:'RISK-QA-SCOPED'},risks:[]};
  const scopedSaved=await save('risk',staffScopedId,0,scopedRisk,sc);
  assert.equal(scopedSaved.status,200,await scopedSaved.clone().text());
  const scopedData=(await scopedSaved.json()).data;
  assert.equal(scopedData.fields.authorId,other.id);assert.equal(scopedData.fields.author,'Other');assert.equal(scopedData.fields.authorMode,'project-pm');
  assert.equal((await save('risk',randomUUID(),0,{...scopedRisk,fields:{...scopedRisk.fields,authorMode:'manual',authorId:admin.id}},sc)).status,403);
  const publishedScoped=await save('risk',staffScopedId,1,{...scopedData,risks:[{id:randomUUID(),description:'Scoped risk QA',impacts:['Jadwal'],severity:'Sedang',probability:'Rendah',response:'Mitigasi'}]},sc,true);
  assert.equal(publishedScoped.status,200,await publishedScoped.clone().text());
  const publishedScopedData=(await publishedScoped.json()).data;
  assert.equal(publishedScopedData.fields.authorId,other.id);assert.equal(publishedScopedData.fields.issued,'true');
  assert.equal((await save('risk',staffScopedId,2,publishedScopedData,sc)).status,409);
  const {rows:[auditActor]}=await pool.query("SELECT user_id FROM audit_logs WHERE action='workspace.risk.published' AND resource_id=$1 ORDER BY created_at DESC LIMIT 1",[staffScopedId]);
  assert.equal(auditActor.user_id,staff.id,'publisher audit actor unchanged');
  const {rows:[unlinkedProject]}=await pool.query("INSERT INTO projects(code,name,customer,manager_id,master_pm_id,master_pm_name,start_date,end_date) VALUES('WF-UNLINK','Unlinked PM project','Client',$1,$2,'Master PM','2027-01-01','2027-12-31') RETURNING id",[admin.id,pm.id]);
  const noPmDirectory=await call('/v1/document-directory?riskProjectId='+unlinkedProject.id,'GET',undefined,ac);
  assert.equal(noPmDirectory.status,200,await noPmDirectory.clone().text());
  assert.equal((await noPmDirectory.json())[0].riskProjectAuthor,null);
  assert.equal((await call('/v1/document-directory?riskProjectId='+unlinkedProject.id,'GET',undefined,sc)).status,403);
  assert.equal((await save('risk',randomUUID(),0,{...scopedRisk,projectId:unlinkedProject.id},ac)).status,400);
  const manualFallback=await save('risk',randomUUID(),0,{...scopedRisk,projectId:unlinkedProject.id,fields:{...scopedRisk.fields,authorMode:'manual',authorId:admin.id}},ac);
  assert.equal(manualFallback.status,200,await manualFallback.clone().text());
  assert.equal((await manualFallback.json()).data.fields.authorId,admin.id);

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
  // Optional project association: general meetings remain owner/admin-only,
  // while project-related meetings obey the existing project ACL and active
  // workflow scope. A saved project association cannot be reassigned/cleared.
  await pool.query('INSERT INTO project_members(project_id,user_id) VALUES($1,$2) ON CONFLICT DO NOTHING',[project.id,staff.id]);
  const {rows:[unavailableProject]}=await pool.query("INSERT INTO projects(code,name,customer,manager_id,start_date,end_date) VALUES('WF002','Restricted project','Client',$1,'2027-01-01','2027-12-31') RETURNING id",[other.id]);
  const generalId=randomUUID(), generalData={...momData,projectId:'',fields:{...momData.fields,purpose:'Rapat umum'}};
  const staffGeneral=await save('mom',generalId,0,generalData,sc);
  assert.equal(staffGeneral.status,200,await staffGeneral.clone().text());
  assert.equal((await pool.query("SELECT project_id FROM workspace_documents WHERE kind='mom' AND id=$1",[generalId])).rows[0].project_id,null);
  assert.equal((await call(path('mom',generalId),'GET',undefined,sc)).status,200);
  assert.equal((await call(path('mom',generalId),'GET',undefined,ac)).status,200);
  assert.equal((await call(path('mom',generalId),'GET',undefined,oc)).status,404);
  assert.ok(!(await (await call('/v1/documents/mom','GET',undefined,oc)).json()).some((r:{id:string})=>r.id===generalId));
  assert.equal((await save('mom',generalId,1,generalData,oc)).status,403);
  assert.equal((await save('mom',generalId,1,{...generalData,projectId:unavailableProject.id},sc)).status,403);
  assert.equal((await save('mom',randomUUID(),0,{...momData,projectId:unavailableProject.id},sc)).status,403);
  const link=await save('mom',generalId,1,{...generalData,projectId:project.id},sc);
  assert.equal(link.status,200,await link.clone().text());
  assert.equal((await link.json()).data.projectId,project.id);
  assert.equal((await pool.query("SELECT project_id FROM workspace_documents WHERE kind='mom' AND id=$1",[generalId])).rows[0].project_id,project.id);
  assert.ok((await (await call('/v1/documents/mom','GET',undefined,sc)).json()).some((r:{id:string})=>r.id===generalId));
  assert.ok(!(await (await call('/v1/documents/mom','GET',undefined,oc)).json()).some((r:{id:string})=>r.id===generalId));
  assert.equal((await call(path('mom',generalId),'GET',undefined,oc)).status,404);
  assert.equal((await call(path('mom',generalId)+'/revisions','GET',undefined,oc)).status,404);
  assert.equal((await save('mom',generalId,2,{...generalData,projectId:project.id},oc)).status,403);
  assert.equal((await save('mom',generalId,2,generalData,sc)).status,409);
  assert.equal((await save('mom',generalId,2,{...generalData,projectId:unavailableProject.id},ac)).status,409);
  const generalPublishedId=randomUUID();
  const generalPublished=await save('mom',generalPublishedId,0,{...generalData,fields:{...generalData.fields,date:'2027-06-02',division:'PMO',numberMode:'Otomatis'}},sc,true);
  assert.equal(generalPublished.status,200,await generalPublished.clone().text());
  const generalIssued=await generalPublished.json();
  assert.equal(generalIssued.data.fields.issued,'true');
  assert.equal(generalIssued.data.fields.number,'NTLN/020627/PMO/2027');
  assert.equal((await pool.query("SELECT project_id FROM workspace_documents WHERE kind='mom' AND id=$1",[generalPublishedId])).rows[0].project_id,null);
  assert.equal((await call(path('mom',generalPublishedId),'GET',undefined,oc)).status,404);
  assert.equal((await save('mom',generalPublishedId,1,{...generalIssued.data,projectId:project.id},sc)).status,409);
  // Automatic issuance cannot consume a manual reservation or reuse an
  // archived number. Manual drafts never reserve numbers; final numbers are
  // normalized and uniqueness is enforced even for concurrent requests.
  const issueRisk={...riskData,risks:[{id:randomUUID(),description:'Risiko QA lanjut',impacts:['Jadwal'],severity:'Sedang',probability:'Rendah',response:'Mitigasi'}]};
  const manualRisk=(number:string)=>({...issueRisk,fields:{...issueRisk.fields,numberMode:'Manual',number}});
  assert.equal((await save('risk',randomUUID(),0,manualRisk(' '),ac,true)).status,400);
  const reservedRisk=randomUUID();
  const manualRiskDraft=await save('risk',reservedRisk,0,manualRisk(' 002/PR/PMO-SDD/VI/2027 '));
  assert.equal(manualRiskDraft.status,200,await manualRiskDraft.clone().text());
  assert.equal((await manualRiskDraft.json()).data.fields.number,'002/PR/PMO-SDD/VI/2027');
  assert.equal((await pool.query("SELECT count(*)::int AS n FROM document_number_reservations WHERE document_id=$1",[reservedRisk])).rows[0].n,0);
  const manualRiskFinal=await save('risk',reservedRisk,1,manualRisk('002/PR/PMO-SDD/VI/2027'),ac,true);
  assert.equal(manualRiskFinal.status,200,await manualRiskFinal.clone().text());
  assert.equal((await save('risk',randomUUID(),0,manualRisk(' 002/pr/pmo-sdd/vi/2027 '),ac,true)).status,409);
  const riskRuns=await Promise.all([randomUUID(),randomUUID()].map(id=>save('risk',id,0,issueRisk,ac,true)));
  for(const r of riskRuns)assert.equal(r.status,200,await r.clone().text());
  assert.deepEqual((await Promise.all(riskRuns.map(r=>r.json()))).map(r=>r.data.fields.number).sort(),['003/PR/PMO-SDD/VI/2027','004/PR/PMO-SDD/VI/2027']);
  const manualAssignment=(number:string)=>({projectId:project.id,fields:{...fields,numberMode:'Manual',number}});
  assert.equal((await save('assignment',randomUUID(),0,manualAssignment(' '),ac,true)).status,400);
  const reservedAssignment=await save('assignment',randomUUID(),0,manualAssignment('002/PM/PMO-SDD/VI/2027'),ac,true);
  assert.equal(reservedAssignment.status,200,await reservedAssignment.clone().text());
  assert.equal((await save('assignment',randomUUID(),0,manualAssignment(' 002/pm/pmo-sdd/vi/2027 '),ac,true)).status,409);
  const nextAssignment=await save('assignment',randomUUID(),0,{projectId:project.id,fields},ac,true);
  assert.equal(nextAssignment.status,200,await nextAssignment.clone().text());
  assert.equal((await nextAssignment.json()).data.fields.number,'003/PM/PMO-SDD/VI/2027');
  const meeting={...momData,fields:{...momData.fields,date:'2027-06-01',division:'PMO',numberMode:'Otomatis',number:'forged'}};
  const momDraft=await save('mom',mom,1,meeting);
  assert.equal(momDraft.status,200,await momDraft.clone().text());
  assert.equal((await momDraft.json()).data.fields.number,undefined);
  const manualMom=(number:string)=>({...meeting,fields:{...meeting.fields,numberMode:'Manual',number}});
  assert.equal((await save('mom',randomUUID(),0,manualMom(' '),ac,true)).status,400);
  const issuedMom=await save('mom',mom,2,meeting,ac,true);
  assert.equal(issuedMom.status,200,await issuedMom.clone().text());
  const momNumber=(await issuedMom.json()).data.fields.number;
  assert.equal(momNumber,'NTLN/010627/PMO/2027');
  const sameDate=await save('mom',randomUUID(),0,meeting,ac,true);
  assert.equal(sameDate.status,200,await sameDate.clone().text());
  assert.equal((await sameDate.json()).data.fields.number,'NTLN/010627/PMO/2027/002');
  assert.equal((await save('mom',randomUUID(),0,manualMom(' ntln/010627/pmo/2027 '),ac,true)).status,409);
  const raceMom=await Promise.all([randomUUID(),randomUUID()].map(id=>save('mom',id,0,manualMom('QA-MOM-ONE'),ac,true)));
  assert.deepEqual(raceMom.map(r=>r.status).sort(),[200,409]);
  // Preserve published number even after logical/document archive removal.
  const deletedMom=await call(path('mom',mom),'DELETE',{version:3},ac);
  assert.equal(deletedMom.status,200,await deletedMom.clone().text());
  assert.equal((await save('mom',randomUUID(),0,manualMom(momNumber),ac,true)).status,409);
  const nextMom=await save('mom',randomUUID(),0,meeting,ac,true);
  assert.equal(nextMom.status,200,await nextMom.clone().text());
  assert.equal((await nextMom.json()).data.fields.number,'NTLN/010627/PMO/2027/003');
  const lessonPath='/lessons/'+randomUUID();
  const lessonData={projectId:project.id,projectName:'Workflow project',preparedByName:'Admin',projectManagerName:'Master PM',documentDate:'2027-06-01',categories:[{id:randomUUID(),name:'QA',items:[{id:randomUUID(),prompt:'Validasi?',answer:'YES'}]}],description:'QA numbering'};
  const lessonDraft={expectedVersion:0,requestId:randomUUID(),status:'DRAFT',data:{...lessonData,numberMode:'Otomatis',number:'forged'}};
  const draftLesson=await call(lessonPath,'PUT',lessonDraft,ac);
  assert.equal(draftLesson.status,200,await draftLesson.clone().text());
  assert.equal((await draftLesson.json()).data.number,undefined);
  const lessonFinal={...lessonDraft,expectedVersion:1,requestId:randomUUID(),status:'FINAL'};
  const issuedLesson=await call(lessonPath,'PUT',lessonFinal,ac);
  assert.equal(issuedLesson.status,200,await issuedLesson.clone().text());
  const issuedLessonRecord=await issuedLesson.json();
  assert.equal(issuedLessonRecord.data.number,'001/LL/PMO-SDD/VI/2027');
  const replayLesson=await call(lessonPath,'PUT',lessonFinal,ac);
  assert.equal(replayLesson.status,200,await replayLesson.clone().text());
  assert.deepEqual(await replayLesson.json(),issuedLessonRecord);
  assert.equal((await call(lessonPath,'PUT',{...lessonFinal,expectedVersion:2,requestId:randomUUID(),data:{...lessonData,numberMode:'Manual',number:'changed'}},ac)).status,409);
  const manualLesson=(number:string)=>({expectedVersion:0,requestId:randomUUID(),status:'FINAL',data:{...lessonData,numberMode:'Manual',number}});
  assert.equal((await call('/lessons/'+randomUUID(),'PUT',manualLesson(' '),ac)).status,422);
  const manualLessonPath='/lessons/'+randomUUID();
  const finalManualLesson=await call(manualLessonPath,'PUT',manualLesson(' QA-LL-01 '),ac);
  assert.equal(finalManualLesson.status,200,await finalManualLesson.clone().text());
  assert.equal((await finalManualLesson.json()).data.number,'QA-LL-01');
  assert.equal((await call('/lessons/'+randomUUID(),'PUT',manualLesson('qa-ll-01'),ac)).status,409);
  assert.ok((await (await call('/lessons','GET',undefined,ac)).json()).records.some((r:{number?:string})=>r.number==='QA-LL-01'));
  assert.equal((await call(manualLessonPath,'DELETE',undefined,ac)).status,200);
  assert.equal((await call('/lessons/'+randomUUID(),'PUT',manualLesson('QA-LL-01'),ac)).status,409);
  // Use another draft to prove migration replay history still matches canonical
  // content, independently of the deliberately deleted MOM numbering fixture.
  const baselineMomId=randomUUID();
  const baselineMom=await save('mom',baselineMomId,0,momData);
  assert.equal(baselineMom.status,200,await baselineMom.clone().text());
  const baselineCanonical=(await pool.query("SELECT data::text AS payload FROM workspace_documents WHERE kind='mom' AND id=$1",[baselineMomId])).rows[0].payload;
  const baselineHash=createHash('sha256').update(baselineCanonical,'utf8').digest('hex');
  // Replay the migration against existing records inside a rollback-only transaction
  // under a search_path that excludes extensions installed in other schemas.
  const client=await pool.connect();
  try{
    await client.query('BEGIN');
    await client.query('SET LOCAL search_path TO '+schema+',pg_catalog');
    await client.query('DROP TABLE workspace_document_revisions,risk_document_sequences');
    const migration=await readFile(new URL('../../database/013-document-workflow.sql',import.meta.url),'utf8');
    await client.query(migration);
    const {rows:[baseline]}=await client.query("SELECT event,content_hash,content FROM workspace_document_revisions WHERE kind='mom' AND document_id=$1",[baselineMomId]);
    assert.equal(baseline.event,'baseline');assert.equal(baseline.content_hash,baselineHash);assert.equal(baseline.content,null);
  }finally{await client.query('ROLLBACK');client.release()}
  assert.equal((await pool.query("SELECT count(*)::int AS n FROM audit_logs WHERE action='workspace.risk.deleted'")).rows[0].n,1);
 }finally{await app.close();await pool.end();await db.query('DROP SCHEMA '+schema+' CASCADE');await db.end()}
});
