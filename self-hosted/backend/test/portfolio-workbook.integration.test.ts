import 'dotenv/config';
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {randomUUID,createHash} from 'node:crypto';
import {mkdtemp,rm,readdir,writeFile,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createServer} from 'node:net';
import {zipSync,strToU8,unzipSync,strFromU8} from 'fflate';
import {portfolioFixture} from './portfolio-fixture.js';
import {parsePortfolioWorkbook} from '../src/portfolio-workbook-integrity.js';
import {verifyRestoredWorkbooks} from '../../scripts/verify-restored-workbooks.mjs';
import argon2 from 'argon2';
import {Pool} from 'pg';
import {createApp} from '../src/app.js';
import {migrate} from '../src/migrate.js';
import {workbookMime} from '../src/portfolio-workbook.js';

test('G5.2 original XLSX upload is screened, atomic, immutable and Super Admin only',{skip:!process.env.DATABASE_URL},async()=>{
  const schema='test_'+randomUUID().replaceAll('-','');
  const db=new Pool({connectionString:process.env.DATABASE_URL});
  await db.query('CREATE SCHEMA '+schema);
  const pool=new Pool({connectionString:process.env.DATABASE_URL,options:'-c search_path='+schema+',public'});
  const folder=await mkdtemp(join(tmpdir(),'shockwave-workbooks-'));
  const envKeys=['STORAGE_DIR','CLAMAV_ENABLED','CLAMAV_HOST','CLAMAV_PORT','UPLOAD_FILES_PER_HOUR','RATE_IMPORT_PER_MIN','APP_ORIGIN'] as const;
  const before=Object.fromEntries(envKeys.map(key=>[key,process.env[key]]));
  const origin='http://localhost:3000';
  process.env.STORAGE_DIR=folder;process.env.APP_ORIGIN=origin;
  process.env.CLAMAV_ENABLED='true';
  // This isolated integration fixture exercises more than 15 upload attempts
  // (including denied and invalid requests) in one minute. Keep the route
  // limiter enabled, but reserve its production-default threshold test for
  // the rate-limit regression; the hourly storage quota is still tested here.
  process.env.RATE_IMPORT_PER_MIN='60';
  let reply='stream: OK\0';
  const scanned:Buffer[]=[];
  const scanner=createServer(socket=>{
    let packet=Buffer.alloc(0);
    socket.on('error',()=>{});
    socket.on('data',chunk=>{
      packet=Buffer.concat([packet,chunk]);
      const command='zINSTREAM\0';
      if(packet.length<command.length+4)return;
      const length=packet.readUInt32BE(command.length);
      if(packet.length<command.length+4+length+4)return;
      scanned.push(packet.subarray(command.length+4,command.length+4+length));
      socket.end(reply);
    });
  });
  await new Promise<void>(resolve=>scanner.listen(0,'127.0.0.1',resolve));
  process.env.CLAMAV_HOST='127.0.0.1';process.env.CLAMAV_PORT=String((scanner.address() as {port:number}).port);
  const app=await createApp(pool);
  try{
    await migrate(pool);
    await pool.query("UPDATE access_groups SET data_scope='assigned' WHERE name='Manajer PMO'");
    await pool.query("INSERT INTO access_groups(name,menus,can_edit,can_approve,master_unit_id) VALUES('Denied fixture',ARRAY[]::text[],false,false,(SELECT id FROM master_units WHERE code='PMO'))");
    const password=randomUUID();
    await pool.query(`INSERT INTO users(email,name,role,password_hash,access_group_id,master_unit_id) VALUES('admin@workbook.test','Admin','admin',$1,NULL,(SELECT master_unit_id FROM access_groups WHERE id=NULL)),
('finance@workbook.test','Finance','pm',$1,(SELECT id FROM access_groups WHERE name='Manajer PMO'),(SELECT master_unit_id FROM access_groups WHERE id=(SELECT id FROM access_groups WHERE name='Manajer PMO'))),
('viewer@workbook.test','Viewer','viewer',$1,(SELECT id FROM access_groups WHERE name='Denied fixture'),(SELECT master_unit_id FROM access_groups WHERE id=(SELECT id FROM access_groups WHERE name='Denied fixture')))`,[await argon2.hash(password)]);
    await app.listen(0,'127.0.0.1');const base=await app.getUrl();
    const endpoint='/api/v1/projects/portfolio-snapshot/import',history='/api/v1/projects/master-project-history';
    async function login(who:string){
      const r=await fetch(base+'/api/auth/login',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({email:who+'@workbook.test',password})});
      assert.equal(r.status,200,await r.clone().text());return r.headers.getSetCookie().find(v=>v.startsWith('sw_session='))!.split(';')[0];
    }
    const ac=await login('admin'),fc=await login('finance'),vc=await login('viewer');
    const values=Array(32).fill(null);values[1]='QA-W';values[2]='Workbook QA';values[10]=10;values[11]=2;
    const draft={year:2027,month:6,rows:[{row:2,values}]};
    const previewPath='/api/v1/projects/portfolio-publication-preview';
    const previewRequest=(metadata=draft,cookie=ac)=>fetch(base+previewPath,{method:'POST',headers:{Origin:origin,Cookie:cookie,'Content-Type':'application/json'},body:JSON.stringify(metadata)});
    const preview=async(metadata=draft)=>{
      const response=await previewRequest(metadata);assert.equal(response.status,200,await response.clone().text());return response.json();
    };
    const confirm=(metadata:typeof draft,impact:any)=>({...metadata,expectedSnapshotId:impact.expectedSnapshotId as string|null,expectedActiveSnapshotId:impact.expectedActiveSnapshotId as string|null,previewToken:impact.token as string});
    for(const [cookie,status] of [['',401],[fc,403],[vc,403]] as const)assert.equal((await previewRequest(draft,cookie)).status,status);
    const firstImpact=await preview();
    assert.deepEqual([firstImpact.added,firstImpact.updated,firstImpact.removed,firstImpact.unchanged,firstImpact.count,firstImpact.nextRevision],[1,0,0,0,1,1]);
    assert.equal(firstImpact.active,null);
    const input=confirm(draft,firstImpact);
    const original=portfolioFixture(draft);
    const parts=unzipSync(original);
    const upload=(bytes=original,metadata=input,cookie=ac,name='Original QA.xlsx',requestOrigin=origin)=>{
      const data=Buffer.from(JSON.stringify(metadata)),prefix=Buffer.alloc(4);prefix.writeUInt32BE(data.length);
      return fetch(base+endpoint,{method:'POST',headers:{Origin:requestOrigin,Cookie:cookie,'Content-Type':'application/octet-stream','X-File-Name':encodeURIComponent(name),'X-Shockwave-Request':'1'},body:Buffer.concat([prefix,data,bytes])});
    };
    const get=(path:string,cookie=ac)=>fetch(base+path,{headers:{Cookie:cookie}});
    for(const [cookie,status] of [['',401],[fc,403],[vc,403]] as const)assert.equal((await upload(original,input,cookie)).status,status);
    assert.equal((await upload(original,input,ac,'../secret.xlsx')).status,400);
    assert.equal((await upload(original,input,ac,'a.xlsm')).status,400);
    assert.equal((await upload(original,input,ac,'a.xlsx','https://invalid.example.test')).status,403);
    assert.equal((await upload(Buffer.from('not xlsx'))).status,400);
    assert.equal((await upload(Buffer.from(zipSync({...parts,'xl/vbaProject.bin':strToU8('test')})))).status,400);
    reply='stream: Synthetic.Test FOUND\0';
    assert.equal((await upload()).status,422);
    reply='UNKNOWN COMMAND\0';
    assert.equal((await upload()).status,503);
    assert.equal((await pool.query('SELECT count(*)::int AS n FROM portfolio_snapshots')).rows[0].n,0);
    assert.equal((await pool.query('SELECT count(*)::int AS n FROM portfolio_snapshot_files')).rows[0].n,0);
    assert.deepEqual(await readdir(folder),[]);
    reply='stream: OK\0';
    const modified=values.slice();modified[11]=999;
    const mismatch=await upload(portfolioFixture({...draft,rows:[{row:2,values:modified}]}));
    assert.equal(mismatch.status,409,await mismatch.clone().text());
    assert.match((await mismatch.json()).message,/Isi workbook asli/);
    assert.equal((await upload(portfolioFixture({...draft,year:2028}))).status,409);
    const wrongRow=await upload(portfolioFixture({...draft,rows:[{row:3,values}]}));
    assert.equal(wrongRow.status,409,await wrongRow.clone().text());
    const formulaParts=unzipSync(original);
    formulaParts['xl/worksheets/sheet1.xml']=strToU8(strFromU8(formulaParts['xl/worksheets/sheet1.xml']).replace('<v>2</v>','<f>1+1</f><v>2</v>'));
    assert.equal((await upload(Buffer.from(zipSync(formulaParts)))).status,400);
    assert.equal((await pool.query('SELECT count(*)::int AS n FROM portfolio_active_publication')).rows[0].n,0);
    assert.equal((await pool.query('SELECT count(*)::int AS n FROM portfolio_snapshots')).rows[0].n,0);
    assert.deepEqual(await readdir(folder),[]);
    const created=await upload();assert.equal(created.status,201,await created.clone().text());
    assert.deepEqual(scanned.at(-1),original);
    const saved=(await created.json()).snapshot;
    const entry=(await (await get(history)).json()).entries[0];
    assert.equal(entry.id,saved.id);assert.equal(entry.is_active,true);assert.equal(entry.file_name,'Original QA.xlsx');assert.equal(entry.size_bytes,original.length);assert.equal(entry.scan_state,'clean');
    assert.equal(Object.hasOwn(entry,'storage_key'),false);
    const path=history+'/'+saved.id+'/file';
    for(const [cookie,status] of [['',401],[fc,403],[vc,403]] as const)assert.equal((await get(path,cookie)).status,status);
    const downloaded=await get(path);assert.equal(downloaded.status,200);
    assert.equal(downloaded.headers.get('content-type'),workbookMime);
    assert.equal(downloaded.headers.get('cache-control'),'no-store');
    assert.match(downloaded.headers.get('content-disposition')??'',/Original%20QA\.xlsx/);
    assert.deepEqual(Buffer.from(await downloaded.arrayBuffer()),original);
    const stored=(await pool.query('SELECT * FROM portfolio_snapshot_files WHERE snapshot_id=$1',[saved.id])).rows[0];
    assert.equal(stored.checksum,createHash('sha256').update(original).digest('hex'));
    assert.deepEqual(await readFile(join(folder,stored.storage_key)),original);
    assert.equal((await upload()).status,409);
    const oldPeriod={...draft,month:5};
    const staleCrossPeriod=confirm(oldPeriod,await preview(oldPeriod));
    const updated=values.slice();updated[11]=3;
    const extra=values.slice();extra[1]='QA-W2';extra[2]='Second project';
    const revisionDraft={...draft,rows:[{row:2,values:updated},{row:3,values:extra}]};
    const revisionImpact=await preview(revisionDraft);
    assert.deepEqual([revisionImpact.added,revisionImpact.updated,revisionImpact.removed,revisionImpact.unchanged,revisionImpact.nextRevision],[1,1,0,0,2]);
    assert.equal(revisionImpact.active.id,saved.id);
    const revisionInput=confirm(revisionDraft,revisionImpact);
    assert.equal((await upload(original,{...revisionInput,rows:[{row:2,values}]})).status,409,'Preview must bind confirmed row contents');
    const revisionFile=portfolioFixture(revisionDraft);
    assert.equal((await upload(original,revisionInput)).status,409,'Confirmed metadata must match actual XLSX');
    process.env.UPLOAD_FILES_PER_HOUR='1';
    const quotaDenied=await upload(revisionFile,revisionInput);
    assert.equal(quotaDenied.status,429,await quotaDenied.clone().text());
    assert.match((await quotaDenied.json()).message,/Kuota unggahan/);
    delete process.env.UPLOAD_FILES_PER_HOUR;
    assert.deepEqual(await readdir(join(folder,'workbooks')),[saved.id+'.xlsx']);
    assert.equal((await (await get(history)).json()).entries[0].is_active,true);
    const second=await upload(revisionFile,revisionInput,ac,'Revision 2.xlsx');
    assert.equal(second.status,201,await second.clone().text());
    const secondSnapshot=(await second.json()).snapshot;
    assert.equal(secondSnapshot.revision,2);
    const staleDenied=await upload(original,staleCrossPeriod,ac,'Stale May.xlsx');
    assert.equal(staleDenied.status,409,await staleDenied.clone().text());
    assert.match((await staleDenied.json()).message,/Versi aktif atau isi pratinjau berubah/);
    assert.equal((await pool.query('SELECT snapshot_id FROM portfolio_active_publication')).rows[0].snapshot_id,secondSnapshot.id);
    assert.equal((await pool.query('SELECT count(*)::int AS n FROM portfolio_snapshots')).rows[0].n,2);
    const olderDraft={...oldPeriod,rows:[{row:2,values:extra}]};
    const olderImpact=await preview(olderDraft);
    assert.deepEqual([olderImpact.added,olderImpact.updated,olderImpact.removed,olderImpact.unchanged,olderImpact.nextRevision],[0,0,1,1,1]);
    const older=await upload(portfolioFixture(olderDraft),confirm(olderDraft,olderImpact),ac,'Older cutoff.xlsx');
    assert.equal(older.status,201,await older.clone().text());
    const olderSnapshot=(await older.json()).snapshot;
    const entries=(await (await get(history)).json()).entries;
    assert.equal(entries.length,3);
    assert.deepEqual(entries.filter((e:any)=>e.is_active).map((e:any)=>e.id),[olderSnapshot.id]);
    assert.equal(entries.find((e:any)=>e.id===secondSnapshot.id).latest_for_period,true);
    assert.equal((await (await get('/api/v1/projects/portfolio-periods')).json()).find((e:any)=>e.id===olderSnapshot.id).is_active,true);
    assert.equal((await (await get('/api/v1/projects/portfolio-snapshot?year=2027&month=6&revision=1')).json()).rows[0].actual_amount,'2000000');
    assert.equal((await (await get('/api/v1/projects/portfolio-snapshot?year=2027&month=6')).json()).rows.length,2);
    assert.deepEqual((await (await get('/api/v1/projects/portfolio-periods',fc)).json()),[],'Hidden active version must not leak through periods');
    // Legacy append is still permitted, but cannot silently replace the active workbook.
    const split=extra.slice();split[31]='Last source note';split.push('Current source note','Contract source note');
    const legacy=await fetch(base+'/api/v1/projects/portfolio-snapshot',{method:'POST',headers:{Origin:origin,Cookie:ac,'Content-Type':'application/json'},body:JSON.stringify({year:2027,month:7,expectedSnapshotId:null,rows:[{row:2,values:split}]})});
    assert.equal(legacy.status,201,await legacy.clone().text());
    const splitRead=await (await get('/api/v1/projects/portfolio-snapshot?year=2027&month=7')).json();
    assert.deepEqual(splitRead.rows[0].source_values,split);
    assert.deepEqual((await pool.query('SELECT source_values,source_extra_values FROM portfolio_snapshot_rows WHERE snapshot_id=$1',[splitRead.snapshot.id])).rows[0],{source_values:split.slice(0,32),source_extra_values:split.slice(32)});
    assert.deepEqual((await (await get(history)).json()).entries.filter((e:any)=>e.is_active).map((e:any)=>e.id),[olderSnapshot.id]);
    assert.deepEqual(Buffer.from(await (await get(path)).arrayBuffer()),original);
    assert.equal(await verifyRestoredWorkbooks(pool,folder),3);
    await writeFile(join(folder,stored.storage_key),Buffer.from('tampered'));
    await assert.rejects(verifyRestoredWorkbooks(pool,folder),/Workbook.*mismatch/i);
    assert.equal((await get(path)).status,409);
    await writeFile(join(folder,stored.storage_key),original);
    assert.equal(await verifyRestoredWorkbooks(pool,folder),3);
    await rm(join(folder,stored.storage_key));
    await assert.rejects(verifyRestoredWorkbooks(pool,folder),/Workbook.*missing/i);
    await writeFile(join(folder,stored.storage_key),original);
    assert.equal((await pool.query("SELECT count(*)::int AS n FROM audit_logs WHERE action='portfolio.workbook.uploaded'")).rows[0].n,3);
    assert.equal((await pool.query("SELECT count(*)::int AS n FROM audit_logs WHERE action='portfolio.snapshot.published'")).rows[0].n,3);
    assert.equal((await pool.query("SELECT count(*)::int AS n FROM audit_logs WHERE action='portfolio.workbook.rejected'")).rows[0].n,1);
    assert.equal((await pool.query('SELECT count(*)::int AS n FROM projects')).rows[0].n,0);
    // Demo-sized, genuine XLSX: exceed both the former 200-row and 96 KiB
    // metadata ceilings, but stay under the new independently bounded limits.
    const largeRows=Array.from({length:400},(_,i)=>{
      const v=Array(34).fill(null);v[1]='DEMO-'+(i+1);v[2]='Synthetic project '+(i+1);
      v[10]=10;v[11]=2;v[12]=1;v[24]='Aktif';v[31]='Previous '+i;
      v[32]='Synthetic current note '.repeat(8)+i;v[33]='Contract note';
      return {row:i+2,values:v};
    });
    const largeDraft={year:2027,month:11,rows:largeRows};
    assert.ok(Buffer.byteLength(JSON.stringify(largeDraft))>96*1024);
    const largeImpact=await preview(largeDraft);
    assert.equal(largeImpact.count,400);
    const largeOriginal=portfolioFixture(largeDraft);
    const largeResult=await upload(largeOriginal,confirm(largeDraft,largeImpact),ac,'Demo-size.xlsx');
    assert.equal(largeResult.status,201,await largeResult.clone().text());
    const largeSnapshot=(await largeResult.json()).snapshot;
    assert.equal((await pool.query('SELECT count(*)::int AS n FROM portfolio_snapshot_rows WHERE snapshot_id=$1',[largeSnapshot.id])).rows[0].n,400);
    assert.equal((await pool.query('SELECT snapshot_id FROM portfolio_active_publication')).rows[0].snapshot_id,largeSnapshot.id);
    assert.equal((await (await get('/api/v1/projects/portfolio-snapshot?year=2027&month=11')).json()).rows.length,400);
    assert.equal(await verifyRestoredWorkbooks(pool,folder),4);
    const tooMany={...largeDraft,rows:Array.from({length:1001},(_,i)=>({row:i+2,values:largeRows[0].values.map((v,j)=>j===1?'OVER-'+i:v)}))};
    assert.equal((await previewRequest(tooMany)).status,400);
    assert.equal((await pool.query('SELECT count(*)::int AS n FROM projects')).rows[0].n,0);

    // Integration uses the screened original and immutable publication transaction.
    const {rows:[admin]}=await pool.query("SELECT id FROM users WHERE email='admin@workbook.test'");
    const {rows:[finance]}=await pool.query("SELECT id FROM users WHERE email='finance@workbook.test'");
    const {rows:[existing]}=await pool.query(`INSERT INTO projects(code,name,customer,manager_id,start_date,end_date,contract_value)
      VALUES('P777','Existing project','Preserve customer',$1,current_date,current_date,123456) RETURNING id`,[finance.id]);
    const {rows:[pmMaster]}=await pool.query("INSERT INTO master_entries(kind,name,user_id) VALUES('pm','Finance',$1) RETURNING id",[finance.id]);
    await pool.query("INSERT INTO master_entries(kind,name,code) VALUES('customer','Source customer','SOURCE-QA')");
    const newValues=Array(34).fill(null);newValues[1]='EXT-001';newValues[2]='New integrated project';newValues[4]='Source customer';newValues[6]='Infrastructure';newValues[7]='Network';newValues[10]=10;newValues[11]=2;newValues[24]='Open';newValues[28]='Finance';newValues[31]='Last week';newValues[32]='Current week';newValues[33]='Contract source note';
    const existingValues=newValues.slice();existingValues[1]='EXT-002';existingValues[2]='Existing project';existingValues[24]='Close';
    const integratedDraft={year:2027,month:12,integrateProjects:true,rows:[{row:2,values:newValues},{row:3,values:existingValues}]};
    const integratedFile=portfolioFixture(integratedDraft);
    const integrationPreview=await preview(integratedDraft);
    assert.deepEqual([integrationPreview.reconciliation.created,integrationPreview.reconciliation.review,integrationPreview.reconciliation.conflicts],[1,1,0]);
    assert.equal(integrationPreview.reconciliation.rows[1].projectId,existing.id);
    assert.equal((await pool.query('SELECT count(*)::int AS n FROM projects')).rows[0].n,1,'Preview must not create projects');
    const integrationInput={...confirm(integratedDraft,integrationPreview),integrateProjects:true};
    assert.equal((await upload(integratedFile,integrationInput)).status,409,'Differing code mapping requires explicit approval');
    await pool.query("UPDATE projects SET name='Changed after preview' WHERE id=$1",[existing.id]);
    assert.equal((await upload(integratedFile,{...integrationInput,approveNameMatches:true})).status,409,'Stale identity preview must fail');
    await pool.query("UPDATE projects SET name='Existing project' WHERE id=$1",[existing.id]);
    const approved={...confirm(integratedDraft,await preview(integratedDraft)),integrateProjects:true,approveNameMatches:true};
    const integrated=await upload(integratedFile,approved,ac,'Integrated.xlsx');
    assert.equal(integrated.status,201,await integrated.clone().text());
    const published=await integrated.json();assert.equal(published.linked,2);assert.equal(published.unlinked,0);
    const {rows:[newProject]}=await pool.query("SELECT * FROM projects WHERE code='EXT-001'");
    assert.equal(newProject.manager_id,admin.id,'Master PM must not grant ACL');
    assert.equal(newProject.master_pm_id,pmMaster.id);assert.equal(newProject.pm_unassigned,true);
    assert.equal(newProject.pillar,'IT Infrastructure');assert.equal(newProject.status,'active');assert.equal(newProject.contract_notes,'Contract source note');
    assert.equal(Number(newProject.contract_value),0,'Annual contract portion must not become total contract');
    const {rows:[preserved]}=await pool.query('SELECT * FROM projects WHERE id=$1',[existing.id]);
    assert.equal(preserved.manager_id,finance.id);assert.equal(preserved.customer,'Preserve customer');assert.equal(Number(preserved.contract_value),123456);
    const links=(await pool.query('SELECT project_code,project_id FROM portfolio_snapshot_rows WHERE snapshot_id=$1 ORDER BY source_row',[published.snapshot.id])).rows;
    assert.deepEqual(links,[{project_code:'EXT-001',project_id:newProject.id},{project_code:'EXT-002',project_id:existing.id}]);
    const visible=(await (await get('/api/projects',fc)).json()).projects;
    assert.ok(visible.some((p:any)=>p.id===existing.id));assert.ok(!visible.some((p:any)=>p.id===newProject.id),'Master identity alone cannot grant visibility');
    const repeatPreview=await preview(integratedDraft);
    assert.deepEqual([repeatPreview.reconciliation.linked,repeatPreview.reconciliation.created,repeatPreview.reconciliation.review],[2,0,0]);
    const repeat=await upload(integratedFile,{...confirm(integratedDraft,repeatPreview),integrateProjects:true});
    assert.equal(repeat.status,201,await repeat.clone().text());
    assert.equal((await pool.query('SELECT count(*)::int AS n FROM projects')).rows[0].n,2,'Reimport retains UUIDs');
    const collisionValues=existingValues.slice();collisionValues[2]='Other project';
    const collision={...integratedDraft,rows:[{row:2,values:collisionValues}]};
    const collisionPreview=await preview(collision);assert.equal(collisionPreview.reconciliation.conflicts,1);
    const activeBefore=(await pool.query('SELECT snapshot_id FROM portfolio_active_publication')).rows[0].snapshot_id;
    const denied=await upload(portfolioFixture(collision),{...confirm(collision,collisionPreview),integrateProjects:true});
    assert.equal(denied.status,409);assert.equal((await pool.query('SELECT snapshot_id FROM portfolio_active_publication')).rows[0].snapshot_id,activeBefore);
    assert.equal((await pool.query('SELECT count(*)::int AS n FROM projects')).rows[0].n,2);
    assert.equal(await verifyRestoredWorkbooks(pool,folder),6);
  }finally{
    await app.close();await pool.end();await db.query('DROP SCHEMA '+schema+' CASCADE');await db.end();
    await new Promise<void>(resolve=>scanner.close(()=>resolve()));
    for(const key of envKeys){if(before[key]===undefined)delete process.env[key];else process.env[key]=before[key];}
    await rm(folder,{recursive:true,force:true});
  }
});

test('A1 parses v122 and v133 literal workbook values with original row positions',async()=>{
  for(const length of [32,33,34]){
    const values=Array(length).fill(null);values[1]='001';values[2]='QA & Company';values[10]=1.25;values[11]=0;values[12]=-0.125;values[24]=true;values[31]='First note';
    if(length>32)values[32]='Second note';
    if(length>33)values[33]='Contract note';
    const input={year:2027,rows:[{row:2,values},{row:4,values:values.map((v,i)=>i===1?'002':v)}]};
    assert.deepEqual(await parsePortfolioWorkbook(portfolioFixture(input)),input);
  }
});

test('A1 accepts the implicit XML namespace but rejects unknown prefixes and invalid XML namespace bindings',async()=>{
  const values=Array(32).fill(null);values[1]='QA-XML';values[2]='QA & Company';values[31]='Preserved text';
  const input={year:2027,rows:[{row:2,values}]};
  const original=portfolioFixture(input);
  assert.deepEqual(await parsePortfolioWorkbook(original),input);
  const path='xl/worksheets/sheet1.xml';
  const parts=unzipSync(original),xml=strFromU8(parts[path]);
  assert.ok(xml.includes('xml:space="preserve"'));
  for(const invalid of [
    xml.replace('xml:space="preserve"','unbound:space="preserve"'),
    xml.replace('<worksheet xmlns=','<worksheet xmlns:xml="urn:invalid" xmlns='),
  ]){
    const bytes=Buffer.from(zipSync({...parts,[path]:strToU8(invalid)}));
    await assert.rejects(parsePortfolioWorkbook(bytes),/Struktur Data proyek tidak valid/);
  }
});
