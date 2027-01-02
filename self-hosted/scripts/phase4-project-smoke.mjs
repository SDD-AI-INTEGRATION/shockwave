import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {buffer} from 'node:stream/consumers';

const requireWorkspace=createRequire(new URL('../../workspace-app/package.json',import.meta.url));
const ExcelJS=requireWorkspace('exceljs');
const escaped=value=>String(value).replace(/[.*+?^${}()|[\]\\]/g,'\\$&');

// Runs after the Phase 3 two-project integrated publication in the disposable
// browser database. Existing documents and plans deliberately belong to a
// different, still-authorized operational project.
export async function verifyPhase4ProjectScope({page,snapshot,projectHeader,pool,origin,period,restrictedUser}){
  async function get(path){
    let response=await page.request.get(origin+path);
    // Phase 4 shares the previous phases' fixed minute window. Respect the
    // server's Retry-After once for reads only. Persistent throttling still fails.
    if(response.status()===429){
      const seconds=Number(response.headers()['retry-after']);
      if(Number.isInteger(seconds)&&seconds>=1&&seconds<=60){
        console.info('Phase 4 GET '+path+' throttled. Retrying once after '+seconds+'s.');
        await response.dispose();
        await new Promise(resolve=>setTimeout(resolve,seconds*1000+100));
        response=await page.request.get(origin+path);
      }
    }
    assert.equal(response.status(),200,await response.text());
    return response.json();
  }
  const scope=await get('/api/project-workflow-scope');
  assert.equal(scope.constrained,true);
  assert.ok(Number.isInteger(scope.version)&&scope.version>0);
  const all=(await get('/api/projects')).projects;
  const byId=new Map(all.map(project=>[project.id,project]));
  const active=scope.projectIds.map(id=>byId.get(id));
  assert.ok(active.every(Boolean),'Workflow membership is intersected with authorized projects');
  assert.deepEqual(active.map(project=>project.code),['QA-V133','QA-V133-B']);
  const outside=all.find(project=>project.name==='Proyek Bersama QA');
  assert.ok(outside&&!scope.projectIds.includes(outside.id));
  const documentsBefore=(await pool.query('SELECT kind,id,project_id,data,version FROM workspace_documents ORDER BY kind,id')).rows;
  const sourceBefore=(await pool.query('SELECT * FROM portfolio_snapshot_rows WHERE snapshot_id=$1 ORDER BY source_row',[period.id])).rows;
  const momRecords=await get('/api/v1/documents/mom');
  const oldMom=momRecords.find(record=>record.data.projectId===outside.id);
  assert.ok(oldMom,'The earlier workflow supplies an inactive-project MOM archive');
  // The archive list is a bounded summary; the saved database row is the full-content baseline.
  const oldMomStored=documentsBefore.find(row=>row.kind==='mom'&&row.id===oldMom.id);
  assert.ok(oldMomStored,'The archived MOM has a persisted full document');
  assert.equal(oldMom.version,oldMomStored.version);
  assert.equal(oldMomStored.project_id,outside.id);
  assert.equal(oldMom.data.fields.purpose,oldMomStored.data.fields.purpose);
  assert.ok(!Object.hasOwn(oldMom.data,'photos')&&!Object.hasOwn(oldMom.data,'signatures'),'Archive summaries must not include embedded images');
  const plans=await get('/api/v1/documents/operations');
  assert.ok(plans.some(record=>record.id===outside.id),'The earlier workflow supplies an inactive-project WBS');
  const bastRecords=await get('/api/v1/documents/bast');
  assert.ok(bastRecords.length>0);

  async function navigate(name){
    await page.getByRole('button',{name,exact:true}).first().click();
    await page.locator('main').getByRole('heading',{level:1,name,exact:true}).waitFor();
  }
  async function picker(id,label,display='code-first',empty){
    const trigger=page.locator('#'+id);
    await trigger.waitFor();
    await trigger.click();
    const options=page.getByRole('listbox',{name:label,exact:true});
    await options.waitFor();
    const expected=active.map(project=>{
      if(display==='name-only')return project.name;
      if(display==='name-code')return project.name+project.code;
      return project.code+' · '+project.name;
    });
    assert.deepEqual(await options.getByRole('option').allTextContents(),empty?[empty,...expected]:expected,label+' uses the same ordered active projects');
    await page.keyboard.press('Escape');
    await options.waitFor({state:'hidden'});
  }

  // Dashboard filters and reads of historical reports must preserve the project choices in other modules.
  assert.equal(await snapshot.getByRole('combobox',{name:'Periode snapshot',exact:true}).count(),0);
  const search=snapshot.getByRole('searchbox',{name:'Cari proyek portofolio',exact:true});
  await search.fill('Workbook split QA B');await search.press('Escape');
  await snapshot.getByRole('row').filter({has:page.getByRole('cell',{name:'QA-V133',exact:true})}).waitFor({state:'hidden'});
  await snapshot.getByRole('row').filter({has:page.getByRole('cell',{name:'QA-V133-B',exact:true})}).waitFor();
  assert.deepEqual(await get('/api/project-workflow-scope'),scope);
  await navigate('Penunjukan PM');await picker('assignment-project','Proyek');

  await navigate('Dashboard');
  const historical=await get('/api/v1/projects/portfolio-snapshot?year=2027&month=9&revision=2');
  assert.equal(historical.snapshot.revision,2);
  assert.deepEqual(await get('/api/project-workflow-scope'),scope);
  await navigate('Daftar Risiko');await picker('document-project','Proyek terkait');
  await navigate('Notulen Rapat');
  const momPicker=page.locator('#document-project');
  assert.equal(await momPicker.getAttribute('aria-label'),'Proyek terkait: Rapat Umum / Tidak terkait proyek');
  await picker('document-project','Proyek terkait','code-first','Rapat Umum / Tidak terkait proyek');

  // Saved MOM content and revision access are independent of new-project choices.
  await page.getByRole('button',{name:/Arsip dokumen/}).click();
  const momArchive=page.getByRole('dialog',{name:'Arsip dokumen',exact:true});
  const momTitle=oldMom.data.fields.projectName||oldMom.data.fields.purpose;
  assert.ok(momTitle);
  await momArchive.getByRole('button',{name:new RegExp('^'+escaped(momTitle)+'(?:\\s|$)')}).click();
  await momArchive.waitFor({state:'hidden'});
  const fullMom=await get('/api/v1/documents/mom/'+oldMom.id);
  assert.equal(fullMom.version,oldMomStored.version);
  assert.deepEqual(fullMom.data,oldMomStored.data,'Opening an archived MOM returns the full persisted document');
  await page.locator('.document-editor-pane').getByRole('heading',{name:'Tujuan Rapat',exact:true}).waitFor();
  assert.equal(await momPicker.isDisabled(),true,'Saved linked MOM must not be reassigned');
  const revisions=await get('/api/v1/documents/mom/'+oldMom.id+'/revisions');
  assert.ok(revisions.length>0,'The inactive-project MOM retains revision history');
  assert.ok(revisions.some(revision=>revision.version===oldMom.version));

  await navigate('BAST');await picker('bast-project','Proyek');
  const bastArchiveResponse=page.waitForResponse(response=>response.request().method()==='GET'&&new URL(response.url()).pathname==='/api/v1/documents/bast');
  await page.getByRole('button',{name:'Arsip dokumen',exact:true}).click();
  const bastArchive=page.getByRole('dialog',{name:'Arsip dokumen BAST',exact:true});
  const oldBast=bastRecords[0];
  const archiveResponse=await bastArchiveResponse;
  assert.equal(archiveResponse.status(),200,await archiveResponse.text());
  assert.ok((await archiveResponse.json()).some(record=>record.id===oldBast.id),'Saved BAST is returned by the archive');
  await bastArchive.getByRole('searchbox',{name:'Cari arsip BAST',exact:true}).fill(oldBast.data.fields.work);
  await bastArchive.getByRole('button',{name:new RegExp('^'+escaped(oldBast.data.fields.work))}).click();
  await bastArchive.waitFor({state:'hidden'});
  const fullBast=await get('/api/v1/documents/bast/'+oldBast.id);
  const oldBastStored=documentsBefore.find(row=>row.kind==='bast'&&row.id===oldBast.id);
  assert.ok(oldBastStored,'Archived BAST has a persisted full document');
  assert.equal(fullBast.version,oldBastStored.version);
  assert.deepEqual(fullBast.data,oldBastStored.data,'Opening an archived BAST returns the full persisted document');
  const title=fullBast.data.fields.work;
  assert.ok(title);
  await page.waitForFunction(work=>document.querySelector('.document-page-source article.bast-paper')?.textContent?.toLowerCase().includes(work.toLowerCase()),title);
  if(!fullBast.data.published){
    assert.equal(await page.getByRole('textbox',{name:/^(Nama proyek|Nama pekerjaan)$/}).inputValue(),title);
  }else{
    assert.equal(await page.getByRole('button',{name:'Simpan draf',exact:true}).count(),0,'Published BAST remains read-only');
  }

  await navigate('Lesson Learned');await picker('ll-project','Proyek terkait','name-only');
  const lessonIndex=await get('/api/lessons');
  assert.deepEqual(lessonIndex.projects.map(project=>project.id),scope.projectIds);

  await navigate('Operasional');await picker('ops-project','Pilih proyek','name-code');
  await page.getByRole('button',{name:'Arsip operasional',exact:true}).click();
  const operations=page.getByRole('dialog',{name:'Arsip operasional',exact:true});
  await operations.getByRole('button',{name:new RegExp('^'+escaped(outside.name)+' · Rencana kerja')}).click();
  await operations.waitFor({state:'hidden'});
  const iframe=page.locator('iframe[title="Editor operasional"][src*="'+outside.id+'"]');
  await iframe.waitFor({state:'visible'});
  const frame=await (await iframe.elementHandle()).contentFrame();assert.ok(frame);
  await frame.waitForFunction(()=>window.PMO_WBS?.get().phases.some(phase=>phase.items.some(item=>item.uid==='qa-task')));
  assert.equal(await frame.evaluate(()=>window.PMO_WBS.totals().total),100);
  await page.getByText('Proyek ini berada di luar daftar aktif. Rencana yang dibuka tetap tersedia.',{exact:true}).waitFor();

  // The native meeting request must agree with the UI scope count. The server
  // independently validates these IDs against the current workflow scope.
  await navigate('Rapat korporat');
  await page.getByRole('button',{name:'Buat rapat',exact:true}).first().click();
  const meetingForm=page.getByRole('dialog',{name:'Buat rapat',exact:true});
  await meetingForm.getByLabel('Tanggal rapat',{exact:true}).fill('04/12/2026');
  await meetingForm.locator('input[name=title]').fill('Rapat Phase 4 QA');
  await meetingForm.getByRole('button',{name:'Tambah semua hasil',exact:true}).click();
  await meetingForm.getByText('2 proyek dipilih · 2 cocok',{exact:true}).waitFor();
  assert.equal(await meetingForm.getByText('Moderator',{exact:true}).count(),0);
  const created=page.waitForResponse(response=>response.request().method()==='POST'&&new URL(response.url()).pathname==='/api/meetings');
  await meetingForm.getByRole('button',{name:'Buat rapat',exact:true}).click();
  const response=await created;assert.equal(response.status(),201,await response.text());
  assert.deepEqual(response.request().postDataJSON().project_ids,scope.projectIds);
  const meeting=await response.json();
  await page.getByRole('heading',{name:'Rapat Phase 4 QA',exact:true}).waitFor();
  const meetingProjects=(await pool.query('SELECT project_id FROM corporate_meeting_projects WHERE meeting_id=$1 ORDER BY project_id',[meeting.id])).rows.map(row=>row.project_id);
  assert.deepEqual(meetingProjects,[...scope.projectIds].sort());

  await page.getByRole('button',{name:'Cari proyek atau halaman',exact:true}).click();
  const globalSearch=page.getByRole('dialog',{name:'Cari proyek atau halaman',exact:true});
  await globalSearch.getByRole('textbox',{name:'Cari proyek atau halaman',exact:true}).fill(outside.name);
  await globalSearch.getByText('Tidak ada hasil untuk “'+outside.name+'”.',{exact:true}).waitFor();
  await globalSearch.getByRole('textbox',{name:'Cari proyek atau halaman',exact:true}).fill('Workbook split QA');
  await globalSearch.locator('.command-results strong').first().waitFor();
  assert.deepEqual(await globalSearch.locator('.command-results strong').allTextContents(),active.map(project=>project.name));
  await globalSearch.getByRole('button',{name:'Tutup',exact:true}).click();
  await globalSearch.waitFor({state:'hidden'});

  // Search and the real Assistant Excel download use the same scope without an
  // external AI request or financial-dashboard filter dependency.
  await page.getByRole('button',{name:'Tanya AI',exact:true}).click();
  const assistant=page.getByRole('complementary',{name:'Tanya AI',exact:true});
  async function ask(text){
    await assistant.getByRole('textbox',{name:'Pesan',exact:true}).fill(text);
    await assistant.getByRole('button',{name:'Kirim',exact:true}).click();
    return assistant.getByRole('log').locator('.chat-message:not(.mine)').last();
  }
  await (await ask('cari proyek: '+outside.name)).getByText('Tidak ada proyek yang cocok.',{exact:true}).waitFor();
  const found=await ask('cari proyek: Workbook split QA');
  await found.getByText('Hasil pencarian proyek.',{exact:true}).waitFor();
  assert.deepEqual((await found.locator('button.table-link').filter({has:page.locator('svg')}).allTextContents()).map(text=>text.trim()),active.map(project=>project.name));
  const exported=await ask('Ekspor proyek');
  await exported.getByRole('button',{name:'Unduh Excel',exact:true}).waitFor();
  const pendingDownload=page.waitForEvent('download');
  await exported.getByRole('button',{name:'Unduh Excel',exact:true}).click();
  const download=await pendingDownload;
  const stream=await download.createReadStream();assert.ok(stream);
  const book=new ExcelJS.Workbook();await book.xlsx.load(await buffer(stream));
  const sheet=book.getWorksheet('Daftar Proyek');assert.ok(sheet);
  assert.equal(sheet.actualRowCount,scope.projectIds.length+1);
  assert.deepEqual(scope.projectIds.map((_,index)=>sheet.getCell(index+2,2).value),scope.projectIds);
  await assistant.getByRole('button',{name:'Tutup asisten',exact:true}).click();

  // The unified current list follows workflow membership. Previously removed
  // projects remain authorized through the existing API and saved-document
  // paths above; opening/filtering this list must not resurrect them in scope.
  await navigate('Dashboard');
  await projectHeader.getByRole('button',{name:'Ekspor Excel',exact:true}).waitFor();
  assert.equal(await snapshot.getByRole('combobox',{name:'Periode snapshot',exact:true}).count(),0);
  assert.equal((await pool.query('SELECT snapshot_id FROM portfolio_active_publication WHERE singleton')).rows[0].snapshot_id,period.id);
  const reset=snapshot.getByRole('button',{name:'Reset filter portofolio',exact:true});
  if(await reset.isEnabled())await reset.click();
  assert.equal(await page.getByRole('region',{name:'Daftar proyek',exact:true}).count(),0,'The report uses one unified project list');
  assert.equal(await page.getByRole('button',{name:'Kelola proyek operasional',exact:true}).count(),0);
  assert.equal(await page.getByRole('button',{name:'Kembali ke portofolio',exact:true}).count(),0);
  assert.equal(await page.locator('main table.data-table:visible').count(),1);
  for(const project of active)await snapshot.getByRole('button',{name:project.name,exact:true}).waitFor();
  assert.equal(await snapshot.locator('table.data-table tbody tr').count(),active.length);
  assert.equal(await snapshot.getByRole('button',{name:outside.name,exact:true}).count(),0,'An authorized project removed from the active workflow is not silently reintroduced');
  assert.ok((await get('/api/projects')).projects.some(project=>project.id===outside.id),'Workflow exclusion does not revoke authorized project access');
  await search.fill(outside.name);await search.press('Escape');
  await snapshot.getByRole('button',{name:active[0].name,exact:true}).waitFor({state:'hidden'});
  assert.equal(await snapshot.locator('table.data-table tbody tr').count(),0);
  assert.deepEqual(await get('/api/project-workflow-scope'),scope);
  await reset.click();
  for(const project of active)await snapshot.getByRole('button',{name:project.name,exact:true}).waitFor();
  assert.deepEqual(await get('/api/project-workflow-scope'),scope);

  assert.ok(restrictedUser?.email&&restrictedUser?.password,'Pass the existing member with access only to the inactive project');
  const restricted=await page.context().browser().newPage();
  try{
    await restricted.goto(origin);
    await restricted.locator('#login-id').fill(restrictedUser.email);
    await restricted.locator('#login-password').fill(restrictedUser.password);
    await restricted.getByRole('button',{name:'Masuk',exact:true}).click();
    await restricted.getByRole('button',{name:'Dashboard',exact:true}).click();
    await restricted.getByRole('heading',{name:'Data proyek',exact:true}).waitFor();
    const scopedResponse=await restricted.request.get(origin+'/api/project-workflow-scope');
    assert.equal(scopedResponse.status(),200);
    assert.deepEqual(await scopedResponse.json(),{...scope,projectIds:[]});
    const fallback=restricted.getByRole('region',{name:'Daftar proyek',exact:true});
    await fallback.waitFor();
    assert.equal(await fallback.locator('table.data-table tbody tr').count(),0,'The current fallback honors an empty workflow scope');
    assert.equal(await fallback.getByRole('button',{name:outside.name,exact:true}).count(),0,'Lack of a finance report does not resurrect a removed workflow project');
    const authorizedResponse=await restricted.request.get(origin+'/api/projects');
    assert.equal(authorizedResponse.status(),200);
    assert.ok((await authorizedResponse.json()).projects.some(project=>project.id===outside.id),'The broader authorized catalogue still retains the project');
    const savedMomResponse=await restricted.request.get(origin+'/api/v1/documents/mom/'+oldMom.id);
    assert.equal(savedMomResponse.status(),200);
    const readOnlyMom=await savedMomResponse.json();
    assert.equal(readOnlyMom.id,oldMom.id);
    assert.equal(readOnlyMom.version,oldMomStored.version);
    assert.deepEqual(readOnlyMom.data,oldMomStored.data,'The existing read-only member can still access the complete saved project content');
    assert.equal(await restricted.getByRole('region',{name:'Snapshot portofolio keuangan',exact:true}).count(),1,'Common dashboard shell keeps the operational fallback');
    assert.equal(await restricted.getByRole('button',{name:'Kelola proyek operasional',exact:true}).count(),0);
    assert.equal(await restricted.locator('main table.data-table:visible').count(),1);
    await restricted.getByRole('button',{name:'Cari proyek atau halaman',exact:true}).click();
    const search=restricted.getByRole('dialog',{name:'Cari proyek atau halaman',exact:true});
    await search.getByRole('textbox',{name:'Cari proyek atau halaman',exact:true}).fill(outside.name);
    await search.getByText('Tidak ada hasil untuk “'+outside.name+'”.',{exact:true}).waitFor();
  }finally{await restricted.close();}

  assert.deepEqual((await pool.query('SELECT kind,id,project_id,data,version FROM workspace_documents ORDER BY kind,id')).rows,documentsBefore,'Scoped choices and reopening historical documents never rewrite saved content');
  assert.deepEqual((await pool.query('SELECT * FROM portfolio_snapshot_rows WHERE snapshot_id=$1 ORDER BY source_row',[period.id])).rows,sourceBefore);
  console.log('Phase 4 cross-module scope: shared active choices, meeting membership, Assistant export, empty ACL scope and historical document/plan access passed.');
  return {meetingId:meeting.id};
}
