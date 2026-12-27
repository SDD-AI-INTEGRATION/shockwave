import 'dotenv/config';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdtemp,rm} from 'node:fs/promises';
import {createServer} from 'node:net';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import argon2 from 'argon2';
import {Pool} from 'pg';
import {createApp} from '../src/app.js';
import {migrate} from '../src/migrate.js';
import {portfolioFixture} from './portfolio-fixture.js';

type Project={id:string;code:string;name:string};
type Scope={constrained:boolean;projectIds:string[];version:number};
type Row={row:number;values:(string|number|boolean|null)[]};
const ids=(rows:{id:string}[])=>rows.map(row=>row.id).sort();
const bastFields=()=>Object.fromEntries(['work','location','date','city','attachments','start','end','customer','division','customerSigner','customerRole','provider','providerSigner','providerRole','address','spk','spkDate','pks','pksDate','commitment','progress','interim','final'].map(key=>[key,'']).concat([['ppn','Termasuk PPN']]));
const documentKinds=['mom','assignment','risk','operations','bast'] as const;
type DocumentKind=typeof documentKinds[number];
function documentData(kind:DocumentKind,projectId:string):Record<string,unknown>{
  if(kind==='operations')return {phases:[{items:[{w:100}]}]};
  if(kind==='bast')return {kind:'pekerjaan',projectId,fields:bastFields(),billing:[]};
  return {projectId,fields:{date:'2027-06-01',purpose:'Workflow scope regression'},...(kind==='risk'?{risks:[]}:{})};
}
function lessonInput(project:Project,expectedVersion=0,description='Historical lesson draft'){
  return {expectedVersion,requestId:randomUUID(),status:'DRAFT',data:{projectId:project.id,projectName:project.name,
    preparedByName:'Workflow QA',projectManagerName:'Owner',documentDate:'2027-06-01',categories:[],description}};
}
function workbookRows(projects:Project[]):Row[]{
  return projects.map((project,index)=>{
    const values:(string|number|boolean|null)[]=Array(34).fill(null);
    values[1]=project.code;values[2]=project.name;values[4]='Workbook customer';values[6]='Managed Services';
    values[8]='2027-01-01';values[9]='2027-12-31';values[10]=42.123456;values[11]=9.123456;values[12]=1.000001;
    values[24]='Close';values[31]='Source previous week';values[32]='Source current week';values[33]='Source contract note';
    return {row:index+2,values};
  });
}

test('Phase 4 workflow scope follows explicit integration while preserving ACL, history and original workbooks',
  {skip:!process.env.DATABASE_URL},async t=>{
  const schema='test_'+randomUUID().replaceAll('-','');
  const db=new Pool({connectionString:process.env.DATABASE_URL});
  await db.query('CREATE SCHEMA '+schema);
  const pool=new Pool({connectionString:process.env.DATABASE_URL,options:'-c search_path='+schema+',public'});
  const folder=await mkdtemp(join(tmpdir(),'shockwave-workflow-'));
  const envKeys=['STORAGE_DIR','CLAMAV_ENABLED','CLAMAV_HOST','CLAMAV_PORT','APP_ORIGIN','ASSISTANT_AI'] as const;
  const before=Object.fromEntries(envKeys.map(key=>[key,process.env[key]]));
  const origin='http://localhost:3000';
  process.env.STORAGE_DIR=folder;process.env.APP_ORIGIN=origin;process.env.ASSISTANT_AI='off';process.env.CLAMAV_ENABLED='true';
  // The isolated scanner fixture uses the same INSTREAM protocol as production.
  // Real XLSX bytes still pass container, value-integrity and publication checks.
  let scans=0;
  const scanner=createServer(socket=>{
    let packet=Buffer.alloc(0),offset='zINSTREAM\0'.length;
    socket.on('error',()=>{});
    socket.on('data',chunk=>{
      packet=Buffer.concat([packet,Buffer.isBuffer(chunk)?chunk:Buffer.from(chunk)]);
      while(packet.length>=offset+4){
        const length=packet.readUInt32BE(offset);
        if(packet.length<offset+4+length)return;
        offset+=4+length;
        if(length===0){scans++;socket.end('stream: OK\0');return;}
      }
    });
  });
  await new Promise<void>(resolve=>scanner.listen(0,'127.0.0.1',resolve));
  process.env.CLAMAV_HOST='127.0.0.1';process.env.CLAMAV_PORT=String((scanner.address() as {port:number}).port);
  const app=await createApp(pool);
  try{
    await migrate(pool);
    const password=randomUUID();
    const {rows:[admin,staff,outsider]}=await pool.query(`INSERT INTO users(email,name,role,password_hash,access_group_id,master_unit_id) VALUES('admin@workflow.test','Admin','admin',$1,NULL,(SELECT master_unit_id FROM access_groups WHERE id=NULL)),
('staff@workflow.test','Staff','pm',$1,(SELECT id FROM access_groups WHERE name='Staff PMO'),(SELECT master_unit_id FROM access_groups WHERE id=(SELECT id FROM access_groups WHERE name='Staff PMO'))),
('outsider@workflow.test','Other owner','pm',$1,(SELECT id FROM access_groups WHERE name='Manajer PMO'),(SELECT master_unit_id FROM access_groups WHERE id=(SELECT id FROM access_groups WHERE name='Manajer PMO')))
      RETURNING id,email`,[await argon2.hash(password)]);
    const {rows:[a,b,c,d]}=await pool.query<Project>(`INSERT INTO projects(code,name,customer,manager_id,start_date,end_date,
      pillar,sub_pillar,status,contract_value,revenue_actual,revenue_forecast,contract_notes)
      VALUES('WF-A','Workflow Zulu','Operational customer',$1,'2026-02-01','2026-12-31','Software Development','Operational sub','active',987654321,12345,67890,'Operational contract note'),
      ('WF-B','Workflow Alpha','Operational customer',$2,'2026-02-01','2026-12-31','Software Development','Operational sub','active',987654321,12345,67890,'Operational contract note'),
      ('WF-C','Workflow C','Operational customer',$1,'2026-02-01','2026-12-31','Software Development','Operational sub','active',987654321,12345,67890,'Operational contract note'),
      ('WF-D','Workflow D','Operational customer',$3,'2026-02-01','2026-12-31','Software Development','Operational sub','active',987654321,12345,67890,'Operational contract note')
      RETURNING id,code,name`,[staff.id,admin.id,outsider.id]);
    await pool.query('INSERT INTO project_members(project_id,user_id) VALUES($1,$3),($2,$3)',[a.id,c.id,staff.id]);
    const projectIds=[a.id,b.id,c.id,d.id].sort();
    const originalProjects=(await pool.query('SELECT * FROM projects ORDER BY code')).rows;
    await app.listen(0,'127.0.0.1');const base=await app.getUrl();
    const call=(path:string,method='GET',body?:unknown,cookie='')=>fetch(base+'/api'+path,{method,
      headers:{Origin:origin,'Content-Type':'application/json',Cookie:cookie},body:body===undefined?undefined:JSON.stringify(body)});
    async function json(response:Response,status=200){
      assert.equal(response.status,status,await response.clone().text());return response.json();
    }
    async function login(email:string){
      const response=await call('/auth/login','POST',{email,password});await json(response);
      const cookie=response.headers.getSetCookie().find(value=>value.startsWith('sw_session='))?.split(';')[0];assert.ok(cookie);return cookie;
    }
    const ac=await login(admin.email),sc=await login(staff.email),oc=await login(outsider.email);
    const scope=async(cookie=ac):Promise<Scope>=>json(await call('/project-workflow-scope','GET',undefined,cookie));
    const index=async(cookie=ac)=>json(await call('/lessons','GET',undefined,cookie));
    const ask=(cookie=ac,project_id?:string,question='Ringkas progres minggu ini')=>call('/assistant/ask','POST',{question,project_id},cookie);
    const saveDocument=(kind:DocumentKind,id:string,projectId:string,version=0,cookie=ac)=>
      call('/v1/documents/'+kind+'/'+id,'PUT',{version,data:documentData(kind,projectId)},cookie);
    const sourceRows=async(snapshotId:string)=>(await pool.query('SELECT * FROM portfolio_snapshot_rows WHERE snapshot_id=$1 ORDER BY source_row',[snapshotId])).rows;
    async function publish(projects:Project[],month:number,integrateProjects:boolean){
      const draft={year:2027,month,rows:workbookRows(projects),integrateProjects};
      const preview=await json(await call('/v1/projects/portfolio-publication-preview','POST',draft,ac));
      const metadata={...draft,expectedSnapshotId:preview.expectedSnapshotId,expectedActiveSnapshotId:preview.expectedActiveSnapshotId,previewToken:preview.token};
      const data=Buffer.from(JSON.stringify(metadata)),prefix=Buffer.alloc(4);prefix.writeUInt32BE(data.length);
      const bytes=portfolioFixture(draft);
      const result=await json(await fetch(base+'/api/v1/projects/portfolio-snapshot/import',{method:'POST',headers:{Origin:origin,Cookie:ac,
        'Content-Type':'application/octet-stream','X-File-Name':encodeURIComponent('Workflow '+month+'.xlsx'),'X-Shockwave-Request':'1'},
        body:Buffer.concat([prefix,data,bytes])}),201);
      return {snapshot:result.snapshot as {id:string},bytes};
    }
    const savedDocuments=new Map<DocumentKind,string>();
    const lessonId=randomUUID();
    await t.test('no integrated publication retains every ACL-visible project and permits initial drafts',async()=>{
      assert.equal((await call('/project-workflow-scope')).status,401);
      const initial=await scope();assert.equal(initial.constrained,false);assert.equal(initial.version,0);assert.deepEqual(initial.projectIds.sort(),projectIds);
      const staffScope=await scope(sc);assert.equal(staffScope.constrained,false);assert.deepEqual(staffScope.projectIds.sort(),[a.id,c.id].sort());
      assert.deepEqual(ids((await index()).projects),projectIds);
      assert.deepEqual((await json(await ask())).sources.sort(),[a.code,b.code,c.code,d.code].sort());
      for(const kind of documentKinds){
        const id=kind==='operations'?c.id:randomUUID();savedDocuments.set(kind,id);
        assert.equal((await json(await saveDocument(kind,id,c.id))).version,1);
      }
      assert.equal((await json(await call('/lessons/'+lessonId,'PUT',lessonInput(c),ac))).version,1);
    });

    const priorSnapshotOnly=await publish([c],5,false);
    await t.test('a finance-only publication does not opt an installation into workflow scope',async()=>{
      assert.equal((await scope()).constrained,false);assert.deepEqual((await scope()).projectIds.sort(),projectIds);
      assert.equal((await pool.query('SELECT snapshot_id FROM portfolio_active_publication')).rows[0].snapshot_id,priorSnapshotOnly.snapshot.id);
    });

    const integrated=await publish([a,b],6,true);
    const integratedRows=await sourceRows(integrated.snapshot.id);
    const activeVersion=(await scope()).version;
    await t.test('Lesson choices preserve nonalphabetical workbook order within the current ACL',async()=>{
      assert.ok(a.name.localeCompare(b.name)>0,'The workbook deliberately orders Zulu before Alpha.');
      assert.deepEqual((await index()).projects.map((project:Project)=>project.id),[a.id,b.id]);
      assert.deepEqual((await index(sc)).projects.map((project:Project)=>project.id),[a.id]);
      assert.deepEqual((await index(oc)).projects,[]);
    });
    await t.test('integrated A/B scope intersects UUID ACL even without finance access and preserves empty results',async()=>{
      assert.deepEqual(await scope(),{constrained:true,projectIds:[a.id,b.id],version:activeVersion});assert.ok(activeVersion>0);
      assert.deepEqual((await scope(sc)).projectIds,[a.id]);
      assert.deepEqual(await scope(oc),{constrained:true,projectIds:[],version:activeVersion});
      const staffSnapshot=await json(await call('/v1/projects/portfolio-snapshot?year=2027&month=6','GET',undefined,sc));
      assert.deepEqual(staffSnapshot.rows.map((row:{project_id:string})=>row.project_id),[a.id]);
      assert.ok(staffSnapshot.rows.every((row:{contract_amount:unknown;source_values:unknown[]})=>row.contract_amount!==null&&row.source_values[30]===null));
      assert.deepEqual(ids((await index(sc)).projects),[a.id]);assert.deepEqual((await index(oc)).projects,[]);
      assert.deepEqual((await json(await ask())).sources.sort(),[a.code,b.code].sort());
      const staffAnswer=await json(await ask(sc,undefined,'Ringkas keuangan'));assert.deepEqual(staffAnswer.sources,[a.code]);
      assert.match(staffAnswer.answer,/akses keuangan tidak tersedia/);assert.doesNotMatch(staffAnswer.answer,/987[.,]?654[.,]?321/);
      const emptyAnswer=await json(await ask(oc));assert.deepEqual(emptyAnswer.sources,[]);assert.match(emptyAnswer.answer,/Belum ada proyek/);
      const management=await json(await call('/projects','GET',undefined,ac));assert.deepEqual(ids(management.projects),projectIds);
      const staffManagement=await json(await call('/projects','GET',undefined,sc));assert.deepEqual(ids(staffManagement.projects),[a.id,c.id].sort());
    });

    await t.test('Assistant checks project ACL before rejecting an explicit inactive target',async()=>{
      const inactive=await json(await ask(sc,c.id),409);assert.match(inactive.message,/daftar aktif/);
      assert.equal((await ask(sc,b.id)).status,403);assert.equal((await ask(sc,d.id)).status,403);
      assert.deepEqual((await json(await ask(sc,a.id))).sources,[a.code]);
    });

    await t.test('saved documents, lesson archives and revisions remain readable and editable outside current scope',async()=>{
      for(const [kind,id] of savedDocuments){
        const path='/v1/documents/'+kind+'/'+id;
        assert.equal((await json(await call(path,'GET',undefined,sc))).version,1);
        assert.ok((await json(await call('/v1/documents/'+kind,'GET',undefined,sc))).some((row:{id:string})=>row.id===id));
        assert.equal((await json(await call(path+'/revisions','GET',undefined,sc))).length,1);
        assert.equal((await json(await saveDocument(kind,id,c.id,1,sc))).version,2);
        assert.equal((await json(await call(path+'/revisions','GET',undefined,sc))).length,2);
        assert.equal((await call(path,'GET',undefined,oc)).status,kind==='operations'?403:404);
      }
      const lessonIndex=await index(sc);assert.ok(lessonIndex.records.some((row:{id:string})=>row.id===lessonId));
      assert.ok(!lessonIndex.projects.some((row:{id:string})=>row.id===c.id));
      assert.equal((await json(await call('/lessons/'+lessonId,'GET',undefined,sc))).version,1);
      assert.equal((await json(await call('/lessons/'+lessonId,'PUT',lessonInput(c,1,'Preserved draft edit'),sc))).version,2);
      assert.equal((await json(await call('/lessons/'+lessonId+'/revisions','GET',undefined,sc))).length,2);
      assert.equal((await call('/lessons/'+lessonId,'GET',undefined,oc)).status,404);
    });

    await t.test('new module documents and lesson drafts reject stale inactive project selections atomically',async()=>{
      for(const kind of documentKinds){
        // WBS has one record per project; use another inactive UUID without an existing WBS.
        const project=kind==='operations'?d:c,id=kind==='operations'?d.id:randomUUID();
        const rejected=await json(await saveDocument(kind,id,project.id),409);assert.match(rejected.message,/daftar aktif/);
        assert.equal((await pool.query('SELECT 1 FROM workspace_documents WHERE kind=$1 AND id=$2',[kind,id])).rowCount,0);
        assert.equal((await pool.query('SELECT 1 FROM workspace_document_revisions WHERE kind=$1 AND document_id=$2',[kind,id])).rowCount,0);
      }
      const id=randomUUID();const rejected=await json(await call('/lessons/'+id,'PUT',lessonInput(c),sc),409);assert.match(rejected.message,/daftar aktif/);
      assert.equal((await pool.query('SELECT 1 FROM lesson_documents WHERE id=$1',[id])).rowCount,0);
      assert.equal((await saveDocument('mom',randomUUID(),b.id,0,sc)).status,403);
      assert.equal((await call('/lessons/'+randomUUID(),'PUT',lessonInput(b),sc)).status,403);
    });

    await t.test('an unbound draft can bind an active UUID but cannot bind an inactive UUID',async()=>{
      const id=randomUUID();assert.equal((await json(await saveDocument('mom',id,''))).version,1);
      assert.equal((await saveDocument('mom',id,c.id,1)).status,409);
      assert.equal((await json(await call('/v1/documents/mom/'+id,'GET',undefined,ac))).version,1);
      assert.equal((await json(await saveDocument('mom',id,a.id,1))).version,2);
      assert.equal((await saveDocument('mom',id,b.id,2)).status,409,'An already bound document cannot change its project.');
      assert.equal((await json(await call('/lessons/'+randomUUID(),'PUT',lessonInput(a),ac))).version,1);
    });

    const snapshotOnly=await publish([c],7,false);
    await t.test('newer snapshot-only and JSON revisions leave the integrated workflow pointer unchanged',async()=>{
      assert.equal((await pool.query('SELECT snapshot_id FROM portfolio_active_publication')).rows[0].snapshot_id,snapshotOnly.snapshot.id);
      assert.deepEqual(await scope(),{constrained:true,projectIds:[a.id,b.id],version:activeVersion});
      await json(await call('/v1/projects/portfolio-snapshot','POST',{year:2027,month:8,expectedSnapshotId:null,rows:workbookRows([d])},ac),201);
      assert.deepEqual(await scope(),{constrained:true,projectIds:[a.id,b.id],version:activeVersion});
      assert.equal((await pool.query('SELECT snapshot_id FROM project_workflow_scope')).rows[0].snapshot_id,integrated.snapshot.id);
      assert.equal((await pool.query('SELECT snapshot_id FROM portfolio_active_publication')).rows[0].snapshot_id,snapshotOnly.snapshot.id);
    });

    const replacement=await publish([b,c],9,true);
    const replacementRows=await sourceRows(replacement.snapshot.id);
    await t.test('a later integrated workbook replaces membership and rejects a previously active selection',async()=>{
      assert.deepEqual((await scope()).projectIds,[b.id,c.id]);assert.ok((await scope()).version>activeVersion);
      assert.deepEqual((await scope(sc)).projectIds,[c.id]);
      assert.deepEqual((await json(await ask())).sources.sort(),[b.code,c.code].sort());
      assert.equal((await saveDocument('mom',randomUUID(),a.id)).status,409);
      assert.equal((await json(await saveDocument('mom',randomUUID(),c.id))).version,1);
      assert.equal((await call('/lessons/'+randomUUID(),'PUT',lessonInput(a),sc)).status,409);
      assert.equal((await json(await call('/lessons/'+randomUUID(),'PUT',lessonInput(c),sc))).version,1);
      assert.equal((await json(await call('/lessons/'+lessonId,'GET',undefined,sc))).version,2);
    });

    let manualId='';
    await t.test('native project creation appends to the workflow without synthesizing workbook rows',async()=>{
      const priorVersion=(await scope()).version;
      const saved=await json(await call('/v1/projects','POST',{name:'Manually added workflow project',customer:'Manual customer',pm:null,sales:'',
        pillar:'IT Infrastructure',status:'Aktif',start:null,end:null,value:null,resource:null,billing:'',notes:''},ac),201);
      manualId=saved.id;
      assert.deepEqual((await scope()).projectIds,[b.id,c.id,manualId]);assert.ok((await scope()).version>priorVersion);
      assert.deepEqual((await index()).projects.map((project:Project)=>project.id),[b.id,c.id,manualId]);
      assert.deepEqual((await scope(sc)).projectIds,[c.id]);
      assert.equal((await json(await saveDocument('mom',randomUUID(),manualId))).version,1);
      assert.deepEqual(await sourceRows(replacement.snapshot.id),replacementRows);
      assert.equal((await pool.query('SELECT snapshot_id FROM project_workflow_scope')).rows[0].snapshot_id,replacement.snapshot.id);
      assert.equal((await pool.query('SELECT snapshot_id FROM portfolio_active_publication')).rows[0].snapshot_id,replacement.snapshot.id);
    });

    await t.test('a constrained scope whose members are archived stays empty instead of exposing other projects',async()=>{
      const memberIds=[b.id,c.id,manualId];
      await pool.query('UPDATE projects SET archived_at=now() WHERE id=ANY($1::uuid[])',[memberIds]);
      try{
        const empty=await scope();assert.equal(empty.constrained,true);assert.deepEqual(empty.projectIds,[]);
        assert.deepEqual((await index()).projects,[]);assert.deepEqual((await json(await ask())).sources,[]);
        const management=await json(await call('/projects','GET',undefined,ac));assert.deepEqual(ids(management.projects),[a.id,d.id].sort());
      }finally{await pool.query('UPDATE projects SET archived_at=NULL WHERE id=ANY($1::uuid[])',[memberIds]);}
    });

    await t.test('membership changes preserve operational metadata, all original snapshot rows and archived XLSX bytes',async()=>{
      assert.deepEqual((await pool.query('SELECT * FROM projects WHERE id=ANY($1::uuid[]) ORDER BY code',[projectIds])).rows,originalProjects);
      assert.deepEqual(await sourceRows(integrated.snapshot.id),integratedRows);
      assert.deepEqual(await sourceRows(replacement.snapshot.id),replacementRows);
      for(const publication of [priorSnapshotOnly,integrated,snapshotOnly,replacement]){
        const response=await call('/v1/projects/master-project-history/'+publication.snapshot.id+'/file','GET',undefined,ac);
        assert.equal(response.status,200,await response.clone().text());assert.deepEqual(Buffer.from(await response.arrayBuffer()),publication.bytes);
      }
      assert.equal(scans,4);
      assert.equal((await pool.query('SELECT count(*)::int AS n FROM project_members')).rows[0].n,2,'Workflow membership must not grant additional project access.');
    });
  }finally{
    await app.close();await pool.end();await db.query('DROP SCHEMA '+schema+' CASCADE');await db.end();
    await new Promise<void>(resolve=>scanner.close(()=>resolve()));
    for(const key of envKeys){if(before[key]===undefined)delete process.env[key];else process.env[key]=before[key];}
    await rm(folder,{recursive:true,force:true});
  }
});
