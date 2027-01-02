// Actual browser comparison against pinned original v133 application logic.
// Run after both builds, against a disposable DB. Every server is loopback-only.
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {createRequire} from 'node:module';
import {mkdir,mkdtemp,readFile,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {buffer} from 'node:stream/consumers';
import {createServer} from 'node:net';
import express from 'express';
import argon2 from 'argon2';
import {Pool} from 'pg';
import {chromium} from 'playwright';
import {createApp} from '../backend/dist/app.js';
import {migrate} from '../backend/dist/migrate.js';
import {phase5Fixture,parityExpectations,publicReferenceLogin,workbookBytes} from './phase5-parity-fixture.mjs';

const selfHosted=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const workspace=resolve(selfHosted,'../workspace-app');
const referenceDist=resolve(workspace,'.generated/acceptance-v133-dist');
const requireWorkspace=createRequire(resolve(workspace,'package.json'));
const ExcelJS=requireWorkspace('exceljs');
const sha256=value=>createHash('sha256').update(value).digest('hex');
const evidence=resolve(process.env.SW_PARITY_EVIDENCE_DIR||resolve(selfHosted,'test-results/phase5-parity'));
const fixtureBytes=workbookBytes();
const allMenus=['projects','meetings','assignment','risk','operations','mom','bast','lesson-learned','assistant'];
const serverMenus=['dashboard','projects','meetings','assignments','risks','operations','mom','bast','closure','assistant','finance'];
const roles=[
  {key:'editor',name:'Phase 5 Staff',edit:true,approve:false,menus:allMenus},
  {key:'viewer',name:'Phase 5 Viewer',edit:false,approve:false,menus:allMenus},
  {key:'denied-menu',name:'Phase 5 Project Reader',edit:false,approve:false,menus:['projects']},
  {key:'approver',name:'Phase 5 Manager',edit:true,approve:true,menus:allMenus},
];
const report={schema:1,reference:null,fixture:{sha256:sha256(fixtureBytes),rows:phase5Fixture.rows.length,year:2027,month:9},
  viewports:[{width:1440,height:1000},{width:390,height:844}],comparisons:[],protections:[],workflowRegressions:[],pointerObservations:[],screenshots:[],status:'running',
  limitations:['Screenshots are review evidence; no whole-screen pixel equality is claimed.',
    'The reference uses original application source with explicitly synthetic seed and audited dependencies, not immutable deployment bytes.',
    'The local INSTREAM fixture verifies the upload protocol; real antivirus validation remains a separate existing CI gate.']};
const failures=[];
const contexts=[];
const originalEnv=Object.fromEntries(['STORAGE_DIR','APP_ORIGIN','CLAMAV_ENABLED','CLAMAV_HOST','CLAMAV_PORT','ASSISTANT_AI','OPENAI_API_KEY'].map(key=>[key,process.env[key]]));
let db,pool,app,referenceServer,scanner,browser,storage,schema,scans=0;

async function api(page,path,method='GET',body){
  return page.evaluate(async({path,method,body})=>{
    const response=await fetch(path,{method,headers:body===undefined?undefined:{'Content-Type':'application/json','X-Shockwave-Request':'1'},body:body===undefined?undefined:JSON.stringify(body)});
    const text=await response.text();let data;try{data=JSON.parse(text)}catch{data=text}
    return {status:response.status,data};
  },{path,method,body});
}
async function json(page,path,method='GET',body,status=200){
  const result=await api(page,path,method,body);
  assert.equal(result.status,status,path+': '+JSON.stringify(result.data));return result.data;
}
async function originalBytes(page,path){
  return Buffer.from(await page.evaluate(async path=>{
    const response=await fetch(path);if(!response.ok)throw new Error('Original workbook download failed: '+response.status);
    return [...new Uint8Array(await response.arrayBuffer())];
  },path));
}
async function readPreviewState(page){
  return page.evaluate(()=>new Promise((resolve,reject)=>{
    const request=indexedDB.open('shockwave-review',1);
    request.onsuccess=()=>{const db=request.result;const item=db.transaction('review').objectStore('review').get('state');
      item.onsuccess=()=>{resolve(item.result);db.close()};item.onerror=()=>reject(item.error)};
    request.onerror=()=>reject(request.error);
  }));
}
async function seedPreview(page,origin,state){
  // A test-server-only empty page prevents a race between seeding IndexedDB
  // and the original worker's first read. No production endpoint is modified.
  await page.goto(origin+'/__acceptance_bootstrap__');
  await page.evaluate(state=>new Promise((resolve,reject)=>{
    const request=indexedDB.open('shockwave-review',1);
    request.onupgradeneeded=()=>request.result.createObjectStore('review');
    request.onsuccess=()=>{const db=request.result;const transaction=db.transaction('review','readwrite');
      transaction.objectStore('review').put(state,'state');transaction.oncomplete=()=>{db.close();resolve()};
      transaction.onerror=()=>reject(transaction.error)};
    request.onerror=()=>reject(request.error);
  }),state);
}
async function newPage(kind,origin,email,password,state,compareStandard=false){
  const context=await browser.newContext({viewport:report.viewports[0],locale:'id-ID',timezoneId:'Asia/Jakarta',reducedMotion:'reduce',serviceWorkers:'allow'});
  contexts.push(context);
  // No live identity provider, external AI or remote business endpoint is used.
  await context.route('**/*',route=>{
    const url=new URL(route.request().url());
    if(['http:','https:'].includes(url.protocol)&&url.origin!==origin){failures.push(kind+' unexpected external request: '+url.origin);return route.abort();}
    return route.continue();
  });
  const page=await context.newPage();page.setDefaultTimeout(20_000);
  page.on('pageerror',error=>failures.push(kind+' '+error.message));
  if(kind==='published')await seedPreview(page,origin,state);
  await page.goto(origin);
  await page.locator('#login-id').fill(email);await page.locator('#login-password').fill(password);
  await page.getByRole('button',{name:'Masuk',exact:true}).click();
  await page.getByRole('heading',{name:'Proyek',exact:true}).waitFor();
  const surface={kind,origin,page,standard:compareStandard};
  if(compareStandard){
    // v133 uses the standard workbook layout. Check the admin default before switching.
    await page.getByRole('button',{name:'Dashboard',exact:true}).first().click();
    await page.getByRole('heading',{name:'Project Management',level:1,exact:true}).waitFor();
    await page.evaluate(()=>sessionStorage.setItem('shockwave:dashboard-layout','standard'));
    await page.reload();
    await page.getByRole('heading',{name:'Dashboard',level:1,exact:true}).waitFor();
  }else if(kind==='self-hosted'){
    await page.getByRole('button',{name:'Dashboard',exact:true}).first().click();
    await page.getByRole('heading',{name:'Project Management',level:1,exact:true}).waitFor();
  }
  return surface;
}
const primaryRegion=surface=>surface.kind==='published'
  ?surface.page.getByRole('region',{name:'Daftar proyek',exact:true})
  :surface.page.getByRole('region',{name:'Snapshot portofolio keuangan',exact:true});
const table=surface=>primaryRegion(surface).locator('table.data-table');
const rowFor=(surface,code)=>table(surface).getByRole('row').filter({has:surface.page.getByRole('cell',{name:code,exact:true})});
const search=surface=>surface.page.getByRole('searchbox',{name:surface.kind==='published'?'Cari dalam daftar proyek':'Cari proyek portofolio',exact:true});
async function setQuery(surface,value){
  await search(surface).fill(value);
  // Dismiss through a real outside click. The original type=search input lets
  // Chromium's native Escape action clear its value; it does not implement the
  // newer self-hosted Escape preservation behavior.
  await surface.page.getByRole('heading',{level:1,name:reportPage(surface),exact:true}).click();
  assert.equal(await search(surface).inputValue(),value,'The query being compared remains applied');
}
async function codes(surface){return (await table(surface).locator('tbody td[data-label="Nomor proyek"]').allTextContents()).map(value=>value.trim());}
async function sortByName(surface){
  const control=table(surface).getByRole('button',{name:'Urutkan menurut Nama proyek',exact:true});
  for(let i=0;i<2&&await control.locator('..').getAttribute('aria-sort')!=='ascending';i++)await control.click();
  assert.equal(await control.locator('..').getAttribute('aria-sort'),'ascending');
}
const reportPage=surface=>surface.kind==='published'?'Proyek':surface.standard?'Dashboard':'Project Management';
async function navigate(surface,name){
  if(name==='Proyek')name=reportPage(surface);
  if(name==='Daftar risiko'&&surface.kind!=='published')name='Daftar Risiko';
  await surface.page.setViewportSize(report.viewports[0]);
  await surface.page.getByRole('button',{name,exact:true}).first().click();
  await surface.page.locator('main').getByRole('heading',{level:1,name,exact:true}).waitFor();
}
async function capture(surface,role,viewport,part){
  const name=surface.kind+'-'+role+'-'+viewport+'-'+part+'.png';
  await surface.page.screenshot({path:resolve(evidence,name),animations:'disabled'});report.screenshots.push(name);
}
async function layout(surface,role,viewport,part='table'){
  const metrics=await surface.page.evaluate(()=>{
    const width=innerWidth;const main=document.querySelector('main')?.getBoundingClientRect();
    const dialog=document.querySelector('dialog[open]')?.getBoundingClientRect();
    return {width,documentWidth:document.documentElement.scrollWidth,main:main?{left:main.left,right:main.right}:null,
      dialog:dialog?{left:dialog.left,right:dialog.right,width:dialog.width}:null};
  });
  assert.ok(metrics.documentWidth<=metrics.width+2,surface.kind+' '+viewport+' contains horizontal overflow: '+JSON.stringify(metrics));
  assert.ok(metrics.main&&metrics.main.left>=-2&&metrics.main.right<=metrics.width+2,surface.kind+' main fits viewport');
  if(metrics.dialog)assert.ok(metrics.dialog.left>=-2&&metrics.dialog.right<=metrics.width+2&&metrics.dialog.width>0,surface.kind+' drawer fits viewport');
  await capture(surface,role,viewport,part);
  return metrics;
}

async function publish(surface,fixture=phase5Fixture){
  const {page,kind}=surface;await page.setViewportSize(report.viewports[0]);
  if(kind==='self-hosted')await page.goto(surface.origin+'/#projects');
  const heading=page.locator('.page-heading');
  if(kind==='self-hosted'){
    await heading.getByRole('button',{name:'Excel',exact:true}).click();
    await heading.getByRole('menu',{name:'Excel',exact:true}).getByRole('menuitem',{name:'Impor Excel',exact:true}).click();
  }else await heading.getByRole('button',{name:'Impor Excel',exact:true}).click();
  const importer=page.getByRole('dialog',{name:'Impor Excel',exact:true});
  if(kind==='self-hosted')assert.equal(await importer.getByLabel('Jenis impor',{exact:true}).inputValue(),'portfolio','The dashboard import opens in explicit Master Project mode');
  await importer.getByLabel('Pilih file .xlsx',{exact:true}).setInputFiles({name:fixture.filename,mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:workbookBytes(fixture)});
  if(kind==='published'){
    await importer.getByText(new RegExp(fixture.rows.length+' siap diimpor')).waitFor();
    // The canonical label wraps the select and all option text. Match its
    // visible label prefix, then operate on the actual contained control.
    const cutoff=importer.locator('label').filter({hasText:new RegExp('^Bulan cut-off realisasi '+fixture.year)}).locator('select');
    assert.equal(await cutoff.count(),1);await cutoff.selectOption(String(fixture.month));
    assert.equal(await cutoff.inputValue(),String(fixture.month));
    await importer.getByRole('button',{name:'Lanjutkan ke konfirmasi',exact:true}).click();
    const confirmation=page.getByRole('dialog',{name:'Terbitkan data proyek?',exact:true});
    await confirmation.getByRole('button',{name:'Terbitkan versi ini',exact:true}).click();
    await importer.getByText(new RegExp('^'+fixture.rows.length+' berhasil')).waitFor();
    await importer.getByRole('button',{name:'Tutup',exact:true}).last().click();
  }else{
    await importer.getByText(new RegExp('^'+fixture.rows.length+' baris valid')).waitFor();
    await importer.getByLabel('Bulan cutoff',{exact:true}).selectOption(String(fixture.month));
    await importer.getByRole('checkbox',{name:/Integrasikan proyek operasional/}).check();
    await importer.getByRole('region',{name:'Dampak publikasi',exact:true}).getByRole('heading',{name:/^Pratinjau publikasi/}).waitFor();
    await importer.getByRole('region',{name:'Rekonsiliasi proyek operasional',exact:true}).waitFor();
    await importer.getByRole('checkbox',{name:/Saya telah memeriksa periode/}).check();
    const save=importer.getByRole('button',{name:'Simpan snapshot',exact:true});
    assert.equal(await save.isEnabled(),true,await importer.innerText());
    const [result]=await Promise.all([
      page.waitForResponse(response=>response.request().method()==='POST'&&new URL(response.url()).pathname==='/api/v1/projects/portfolio-snapshot/import'),
      save.click()
    ]);
   assert.equal(result.status(),201,await result.text());surface.publication=(await result.json()).snapshot;
  }
  await importer.waitFor({state:'hidden'});
  if(kind==='self-hosted')await navigate(surface,'Dashboard');
  await table(surface).locator('tbody tr').first().waitFor();
  await primaryRegion(surface).locator('.pagination').getByText(new RegExp('dari '+fixture.rows.length+'$')).waitFor();
}
async function exportWorkbook(surface,filtered=false){
  const heading=surface.page.locator('.page-heading');
  let exportExcel=heading.getByRole('button',{name:'Ekspor Excel',exact:true});
  if(surface.kind==='published'){
    await heading.getByRole('button',{name:'Unduh Excel',exact:true}).click();
    const label=filtered?'Data proyek terfilter (.xlsx)':'Data proyek (.xlsx)';
    exportExcel=heading.getByRole('menuitem',{name:label,exact:true});
  }
  const [download]=await Promise.all([surface.page.waitForEvent('download'),exportExcel.click()]);const stream=await download.createReadStream();assert.ok(stream);
  const book=new ExcelJS.Workbook();await book.xlsx.load(await buffer(stream));
  const sheet=book.getWorksheet('Data proyek');assert.ok(sheet);
  return sheet;
}
function normalizedCell(value){return value instanceof Date?value.toISOString().slice(0,10):value===undefined?null:value;}
function workbookObservation(sheet){
  return {headers:sheet.getRow(1).values.slice(1),rows:Array.from({length:sheet.actualRowCount-1},(_,index)=>
    Array.from({length:34},(_,column)=>normalizedCell(sheet.getCell(index+2,column+1).value)))};
}
function verifyWorkbook(sheet,fixture,expectedCodes,notes){
  const observed=workbookObservation(sheet);assert.equal(sheet.actualColumnCount,34);assert.deepEqual(observed.headers,fixture.headers);
  assert.deepEqual(observed.rows.map(row=>row[1]),expectedCodes,'Downloaded full-result order is independent of pagination');
  const source=new Map(fixture.rows.map(row=>[row.values[1],row.values]));
  for(const [index,row] of observed.rows.entries()){
    const expected=[...source.get(row[1])];expected[0]=index+1;
    if(notes&&row[1]==='QA-P5-Z'){expected[31]=notes.lastWeek;expected[32]=notes.currentWeek;}
    assert.deepEqual(row,expected,'Original numeric precision, identity and all 34 workbook columns: '+row[1]);
    for(let col=11;col<=24;col++)assert.equal(sheet.getCell(index+2,col).numFmt,'#,##0.00');
  }
  return observed;
}
async function openDrawer(surface,code){
  const row=rowFor(surface,code);await row.waitFor();
  if(surface.kind==='published')await row.getByRole('button',{name:phase5Fixture.rows.find(row=>row.values[1]===code).values[2],exact:true}).click();
  else {
    const detail=row.getByRole('button',{name:'Detail proyek '+code,exact:true});
    if(await detail.count())await detail.click();
    else await row.locator('button.table-link').first().click();
  }
  const dialog=surface.page.getByRole('dialog',{name:'Detail proyek',exact:true});await dialog.waitFor();return dialog;
}
// Self-hosted Dashboard links accessible projects directly to Operational Detail.
async function openDashboardDetail(surface,code){
  const row=rowFor(surface,code);await row.waitFor();
  const eye=row.getByRole('link',{name:/^Buka Detail Operasional/});
  if(surface.kind==='self-hosted'&&await eye.count()){
    const href=await eye.getAttribute('href');assert.match(href,/^#operations\/[^/]+\/detail$/);
    await row.locator('button.table-link').first().click();
    await surface.page.waitForURL(url=>url.hash===href);
    const view=surface.page.locator('.ops-project-identity');
    await view.getByRole('heading',{name:phase5Fixture.rows.find(row=>row.values[1]===code).values[2],exact:true}).waitFor();
    assert.equal(await surface.page.getByRole('tab',{name:'Detail',exact:true}).getAttribute('aria-selected'),'true');
    assert.equal(await surface.page.getByRole('dialog',{name:'Detail proyek',exact:true}).count(),0);
    return {view,operational:true};
  }
  return {view:await openDrawer(surface,code),operational:false};
}
async function closeDashboardDetail(surface,detail){
  if(!detail.operational)return closeDrawer(detail.view);
  await surface.page.goto(surface.origin+'/#dashboard');
  await surface.page.getByRole('heading',{name:reportPage(surface),exact:true,level:1}).waitFor();
  if(surface.standard)await sortByName(surface);
}
async function closeDrawer(dialog){await dialog.getByRole('button',{name:'Tutup',exact:true}).last().click();await dialog.waitFor({state:'hidden'});}
async function financeFacts(surface,dialog){
  const section=dialog.locator('.project-facts').filter({hasText:/Keuangan 2027/});
  await section.waitFor();const result={};
  const heading=await section.getByRole('heading').innerText();
  if(surface.kind==='self-hosted')await section.getByText('Skala 10⁶',{exact:true}).waitFor();
  for(const label of ['Kontrak porsi 2027','Realisasi periode','BA yang dikejar']){
    const value=await section.locator('dl > div').filter({hasText:new RegExp('^'+label)}).locator('dd').innerText();
    if(surface.kind==='published'){
      assert.match(value,/Rp/);assert.ok(/juta/.test(value)||/Rp juta/.test(heading),'The million-rupiah unit must be explicit in the value or section heading');
    }else assert.doesNotMatch(value,/Rp|juta/);
    result[label]=Number(value.replace(/[^\d,.-]/g,'').replaceAll('.','').replace(',','.'))*1_000_000;
  }
  return result;
}
async function editNotes(surface,dialog){
  const {page,kind}=surface;
  if(kind==='published')await dialog.getByRole('button',{name:'Ubah informasi operasional',exact:true}).click();
  else await dialog.getByRole('button',{name:'Ubah keterangan mingguan',exact:true}).click();
  const editor=page.getByRole('dialog',{name:kind==='published'?'Ubah informasi operasional':'Ubah keterangan mingguan',exact:true});
  await editor.getByRole('textbox',{name:'Keterangan Minggu Lalu',exact:true}).fill(phase5Fixture.notes.lastWeek);
  await editor.getByRole('textbox',{name:'Keterangan Saat Ini',exact:true}).fill(phase5Fixture.notes.currentWeek);
  await editor.getByRole('button',{name:kind==='published'?'Simpan perubahan':'Simpan keterangan',exact:true}).click();
  const updated=page.getByRole('dialog',{name:'Detail proyek',exact:true});
  const notes=kind==='published'?updated:updated.getByRole('region',{name:'Keterangan mingguan',exact:true});
  await notes.getByText(phase5Fixture.notes.currentWeek,{exact:true}).waitFor();return updated;
}
async function assertSingleProjectSurface(surface){
  if(surface.kind!=='self-hosted')return;
  await primaryRegion(surface).getByRole('heading',{name:'Daftar proyek',exact:true}).waitFor();
  await surface.page.getByRole('region',{name:'Daftar proyek',exact:true}).waitFor({state:'detached'});
  assert.equal(await surface.page.getByRole('region',{name:'Daftar proyek',exact:true}).count(),0,'A ready portfolio does not render the operational list');
  assert.equal(await surface.page.locator('main table.data-table:visible').count(),1,'Exactly one project table is visible');
  assert.equal(await surface.page.getByRole('button',{name:'Kelola proyek operasional',exact:true}).count(),0,'Current projects are directly accessible without a second project view');
  assert.equal(await primaryRegion(surface).getByRole('heading',{name:'Daftar proyek',exact:true}).innerText(),'Daftar proyek');
}
async function coreFlow(surface){
  await sortByName(surface);assert.deepEqual(await codes(surface),parityExpectations.alphabeticalCodes);
  await assertSingleProjectSurface(surface);
  const initial=verifyWorkbook(await exportWorkbook(surface),phase5Fixture,parityExpectations.alphabeticalCodes);
  // The exact percentage is an independent fixture expectation. Its rounding
  // is also compared against the actual original formatter in the shared tests.
  await surface.page.getByText('43,8%',{exact:true}).first().waitFor();
  for(const [index,viewport] of report.viewports.entries()){
    const label=index?'mobile':'desktop';await surface.page.setViewportSize(viewport);
    await surface.page.evaluate(()=>scrollTo(0,0));await layout(surface,'admin',label,'dashboard');
    await table(surface).scrollIntoViewIfNeeded();await assertSingleProjectSurface(surface);await layout(surface,'admin',label);
    if(surface.kind==='self-hosted'){
      const alpha=await openDashboardDetail(surface,'QA-P5-A');assert.equal(alpha.operational,true);
      assert.deepEqual(await financeFacts(surface,alpha.view),{'Kontrak porsi 2027':20_000_000,'Realisasi periode':0,'BA yang dikejar':20_000_000});
      await layout(surface,'admin',label,'operations-detail');
      await closeDashboardDetail(surface,alpha);
      const zulu=await openDashboardDetail(surface,'QA-P5-Z');assert.equal(zulu.operational,true);
      assert.deepEqual(await financeFacts(surface,zulu.view),{'Kontrak porsi 2027':100_000_000,'Realisasi periode':60_000_000,'BA yang dikejar':40_000_000});
      await closeDashboardDetail(surface,zulu);
      if(index===0){
        await surface.page.goto(surface.origin+'/#projects');
        await surface.page.getByRole('button',{name:'Zulu acceptance',exact:true}).click();
        const drawer=await editNotes(surface,surface.page.getByRole('dialog',{name:'Detail proyek',exact:true}));
        await closeDrawer(drawer);
        await navigate(surface,'Dashboard');await sortByName(surface);
      }
      continue;
    }
    let dialog=await openDrawer(surface,'QA-P5-A');
    await dialog.getByRole('heading',{name:'Alpha acceptance',exact:true}).waitFor();
    assert.deepEqual(await financeFacts(surface,dialog),{'Kontrak porsi 2027':20_000_000,'Realisasi periode':0,'BA yang dikejar':20_000_000});
    await layout(surface,'admin',label,'drawer');
    const nav=dialog.getByRole('navigation',{name:'Navigasi detail proyek',exact:true});
    assert.equal(await nav.getByRole('button',{name:'Proyek sebelumnya',exact:true}).isDisabled(),true);
    await nav.getByRole('button',{name:'Proyek berikutnya',exact:true}).click();
    await dialog.getByRole('heading',{name:'Zulu acceptance',exact:true}).waitFor();
    assert.deepEqual(await financeFacts(surface,dialog),{'Kontrak porsi 2027':100_000_000,'Realisasi periode':60_000_000,'BA yang dikejar':40_000_000});
    assert.equal(await nav.getByRole('button',{name:'Proyek berikutnya',exact:true}).isDisabled(),true);
    if(index===0)dialog=await editNotes(surface,dialog);
    await closeDrawer(dialog);
  }
  await surface.page.setViewportSize(report.viewports[0]);
  await setQuery(surface,'Zulu acceptance');
  await rowFor(surface,'QA-P5-A').waitFor({state:'hidden'});assert.deepEqual(await codes(surface),['QA-P5-Z']);
  verifyWorkbook(await exportWorkbook(surface,true),phase5Fixture,['QA-P5-Z'],phase5Fixture.notes);
  await setQuery(surface,'');await rowFor(surface,'QA-P5-A').waitFor();
  await surface.page.reload();await surface.page.getByRole('heading',{name:reportPage(surface),exact:true}).waitFor();
  await sortByName(surface);await rowFor(surface,'QA-P5-Z').getByRole('cell',{name:phase5Fixture.notes.currentWeek,exact:true}).waitFor();
  const updated=verifyWorkbook(await exportWorkbook(surface),phase5Fixture,parityExpectations.alphabeticalCodes,phase5Fixture.notes);
  let path;
  if(surface.kind==='published'){const history=await json(surface.page,'/api/v1/projects/import-history');path='/api/v1/projects/import-history/'+history.activeId;}
  else path='/api/v1/projects/master-project-history/'+surface.publication.id+'/file';
  assert.deepEqual(await originalBytes(surface.page,path),fixtureBytes,'Live note edits preserve original uploaded workbook bytes');
  console.log('Phase 5 '+surface.kind+': desktop/mobile core flow and real workbook downloads passed.');
  return {initial,updated};
}

async function inspectPicker(surface,id,label){
  const trigger=surface.page.locator('#'+id);await trigger.click();
  const list=surface.page.getByRole('listbox',{name:label,exact:true});await list.waitFor();
  const values=(await list.getByRole('option').allTextContents()).map(value=>value.replace(/^[^·]+ · /,'').trim());
  await surface.page.keyboard.press('Escape');await list.waitFor({state:'hidden'});return values;
}
async function commonScope(surface){
  const values={};
  await navigate(surface,'Penunjukan PM');values.assignment=await inspectPicker(surface,'assignment-project','Proyek');
  await navigate(surface,'Daftar risiko');values.risk=await inspectPicker(surface,'document-project','Proyek terkait');
  await navigate(surface,'Lesson Learned');values.lessons=await inspectPicker(surface,'ll-project','Proyek terkait');
  await navigate(surface,surface.kind==='published'?'Notulen (MOM)':'Notulen Rapat');
  if(surface.kind==='published'){
    assert.equal(await surface.page.locator('#document-project').count(),0,'Published v133 has no project picker');
  }else{
    // Self-hosted now supports an optional project association, while the standalone MOM persists.
    const picker=surface.page.locator('#document-project');
    assert.equal(await picker.count(),1);
    assert.equal(await picker.getAttribute('aria-label'),'Proyek terkait: Rapat Umum / Tidak terkait proyek');
    values.mom=await inspectPicker(surface,'document-project','Proyek terkait');
    assert.deepEqual(values.mom,['Rapat Umum / Tidak terkait proyek',...values.risk]);
    await surface.page.locator('.document-editor-pane').getByRole('heading',{name:'Tujuan Rapat',exact:true}).waitFor();
  }
  await navigate(surface,'Proyek');return values;
}

async function matchedRole(surface,role){
  await sortByName(surface);assert.deepEqual(await codes(surface),parityExpectations.alphabeticalCodes);
  await assertSingleProjectSurface(surface);
  const heading=surface.page.locator('.page-heading');
  assert.equal(await heading.getByRole('button',{name:'Impor Excel',exact:true}).count(),0,'Only administrator imports');
  if(surface.kind==='self-hosted')assert.equal(await heading.getByRole('button',{name:'Excel',exact:true}).count(),0,'The Dashboard must not offer the Master Project import menu');
  for(const [index,viewport] of report.viewports.entries()){
    await surface.page.setViewportSize(viewport);await table(surface).scrollIntoViewIfNeeded();
    const detail=await openDashboardDetail(surface,'QA-P5-Z');
    const dialog=detail.view;
    await layout(surface,role.key,index?'mobile':'desktop',detail.operational?'operations-detail':'drawer');
    if(surface.kind==='published'){
      const action=dialog.getByRole('button',{name:'Ubah informasi operasional',exact:true});
      assert.equal(await action.count(),role.edit?1:0,'Matching edit capability controls weekly-note mutation');
      if(role.edit)assert.equal(await action.isEnabled(),true);
      await closeDrawer(dialog);
    }else{
      assert.equal(detail.operational,role.menus.includes('operations'),'Only roles with Operations access navigate directly');
      if(detail.operational){
        const action=dialog.getByRole('button',{name:/^Ubah detail/});
        assert.equal(await action.count(),role.edit?1:0,'Operational Detail enforces edit capability');
        if(role.edit)assert.equal(await action.isEnabled(),true);
      }else assert.equal(await dialog.getByRole('button',{name:'Ubah keterangan mingguan',exact:true}).count(),0);
      await closeDashboardDetail(surface,detail);
      await surface.page.goto(surface.origin+'/#projects');
      await surface.page.getByRole('heading',{name:'Proyek',exact:true,level:1}).waitFor();
      await surface.page.getByRole('button',{name:'Zulu acceptance',exact:true}).click();
      const master=surface.page.getByRole('dialog',{name:'Detail proyek',exact:true});
      const action=master.getByRole('button',{name:'Ubah keterangan mingguan',exact:true});
      assert.equal(await action.count(),role.edit?1:0,'Master Project enforces weekly-note edit permission');
      if(role.edit)assert.equal(await action.isEnabled(),true);
      await closeDrawer(master);
      await navigate(surface,'Dashboard');
      await sortByName(surface);
    }
  }
  await surface.page.setViewportSize(report.viewports[0]);
  if(!role.menus.includes('risk')){
    assert.equal(await surface.page.getByRole('button',{name:/^Daftar Risiko$/i}).count(),0);
    assert.equal((await api(surface.page,'/api/v1/documents/risk')).status,403,'Denied menu remains denied at API');
  }
  if(!role.edit)assert.equal((await api(surface.page,'/api/v1/documents/mom/'+randomUUID(),'PUT',{
    version:0,data:{fields:{purpose:'Read-only requests must not save'}}})).status,403,'Read-only capability is enforced beyond hidden controls');
  return {codes:await codes(surface),canEdit:role.edit,riskMenu:role.menus.includes('risk')};
}

async function selfHostedProtections(surface,restricted,users,projects){
  const page=restricted.page;
  const visible=(await json(page,'/api/projects')).projects;
  assert.deepEqual(visible.map(project=>project.id),[projects.get('QA-P5-A')]);
  const reportResponse=await api(page,'/api/v1/projects/portfolio-snapshot?year=2027&month=9');
  assert.equal(reportResponse.status,200);
  const scoped=await json(page,'/api/v1/projects/portfolio-snapshot?year=2027&month=9');
  assert.deepEqual(scoped.rows.map(row=>row.project_id),[projects.get('QA-P5-A')]);
  assert.ok(scoped.rows.every(row=>row.contract_amount===null&&row.actual_amount===null&&row.monthly_amounts.every(value=>value===null)&&row.source_values.slice(10,24).every(value=>value===null)&&row.source_values[25]===null&&row.source_values.slice(30).every(value=>value===null)));
  assert.equal((await api(page,'/api/v1/projects/portfolio-target?year=2027&month=9')).status,403);
  assert.equal((await api(page,'/api/projects/'+projects.get('QA-P5-Z')+'/metadata','PATCH',{pillar:'Managed Services',sub_pillar:'Denied'})).status,403);
  assert.equal((await api(page,'/api/v1/projects/'+projects.get('QA-P5-A')+'/weekly-notes','PATCH',{
    currentWeek:'must not save',weeklyBaseline:{lastWeek:'Alpha previous source week',currentWeek:'Alpha current source week'}})).status,403);
  const scopedPortfolio=page.getByRole('region',{name:'Snapshot portofolio keuangan',exact:true});
  await scopedPortfolio.getByRole('heading',{name:'Data proyek',exact:true}).waitFor();
  await scopedPortfolio.getByRole('button',{name:/^Alpha acceptance/}).waitFor();
  assert.equal(await scopedPortfolio.locator('table.data-table th').filter({hasText:/Kontrak porsi|Realisasi revenue|Penagihan|Keterangan/}).count(),0);
  assert.equal(await page.getByRole('button',{name:'Kelola proyek operasional',exact:true}).count(),0);
  assert.equal(await page.locator('main table.data-table:visible').count(),1,'Finance-less users retain one directly accessible operational list');
  const restrictedDetail=await openDashboardDetail(restricted,'QA-P5-A');
  assert.equal(restrictedDetail.operational,true,'Authorized non-finance Operations link remains accessible');
  await restrictedDetail.view.getByRole('heading',{name:'Alpha acceptance',exact:true}).waitFor();
  assert.equal(await restrictedDetail.view.getByRole('region',{name:'Keuangan 2027',exact:true}).count(),0);
  await closeDashboardDetail(restricted,restrictedDetail);
  report.protections.push({name:'self-hosted project ACL, separate finance capability and direct operational detail',status:'passed'});

  // Use ready documents and matching authorized projects. This distinguishes
  // the approval restriction from a merely incomplete or inaccessible draft.
  const projectId=projects.get('QA-P5-Z');
  const master=(await pool.query("SELECT id FROM master_entries WHERE kind='pm' AND name='Synthetic manager Z'")).rows[0].id;
  const assignmentId=randomUUID(),lessonId=randomUUID();
  const fields={projectName:'Zulu acceptance',projectNo:'QA-P5-Z',customer:'Synthetic customer Z',classification:'Sedang',
    pmId:master,pm:'Synthetic manager Z',pmTitle:'Project Manager',pmUnit:'',signerId:users.approver.id,
    numberMode:'Otomatis',number:'',place:'Jakarta',date:'2027-09-30'};
  await json(surface.page,'/api/v1/documents/assignment/'+assignmentId,'PUT',{version:0,data:{projectId,fields}},200);
  const lessonData={projectId,projectName:'Zulu acceptance',preparedByName:'Synthetic author',projectManagerName:'Synthetic manager Z',documentDate:'2027-09-30',
    categories:[{id:randomUUID(),name:'Synthetic acceptance',items:[{id:randomUUID(),prompt:'Was the synthetic project reviewed?',answer:'YES'}]}],description:'Synthetic completed checklist'};
  await json(surface.page,'/api/lessons/'+lessonId,'PUT',{expectedVersion:0,requestId:randomUUID(),status:'DRAFT',data:lessonData});
  const meeting=await json(surface.page,'/api/meetings','POST',{title:'Phase 5 ready meeting',date:'2027-09-30',moderatorId:users.admin.id,moderator:'Phase 5 Admin',notes:'Synthetic acceptance',project_ids:[...projects.values()]},201);
  let version=meeting.version;
  for(const id of projects.values()){
    const saved=await json(surface.page,'/api/meetings/'+meeting.id+'/reviews/'+id,'PUT',{version,review:{review:'updated',health:'on_track',summary:'Synthetic review complete',items:[],actions:[]}});
    version=saved.version;
  }
  for(const key of ['editor','approver']){
    const actor=users[key].surface;const allowed=key==='approver';
    await navigate(actor,'Rapat korporat');
    await actor.page.getByRole('row').filter({has:actor.page.getByRole('button',{name:'Phase 5 ready meeting',exact:true})}).getByRole('button',{name:'Tinjau dokumen',exact:true}).click();
    await actor.page.getByText('Siap',{exact:true}).waitFor();
    const finalize=actor.page.getByRole('button',{name:'Finalkan rapat',exact:true});
    assert.equal(await finalize.isEnabled(),allowed,'Ready meeting approval capability');
    if(!allowed)await actor.page.getByText('Finalisasi memerlukan hak persetujuan.',{exact:true}).waitFor();
    await navigate(actor,'Penunjukan PM');await actor.page.getByRole('button',{name:/^Arsip dokumen/}).click();
    const archive=actor.page.getByRole('dialog',{name:'Arsip dokumen',exact:true});
    await archive.getByRole('button',{name:/^Zulu acceptance/}).click();await archive.waitFor({state:'hidden'});
    assert.equal(await actor.page.getByRole('button',{name:'Terbitkan Dokumen',exact:true}).isEnabled(),allowed,'Complete assignment approval capability');
    if(!allowed)await actor.page.locator('#assignment-approval-permission').waitFor();
    const editor=actor.page.locator('.document-editor-pane');
    await editor.getByLabel('Tempat surat',{exact:true}).fill('Synthetic editable draft '+key);
    assert.equal(await editor.getByLabel('Tempat surat',{exact:true}).inputValue(),'Synthetic editable draft '+key);
    const saveAssignment=actor.page.getByRole('button',{name:'Simpan perubahan',exact:true});
    assert.equal(await saveAssignment.isEnabled(),true,'Draft editing remains available');
    const assignmentResponse=await Promise.all([
      actor.page.waitForResponse(response=>response.request().method()==='PUT'&&new URL(response.url()).pathname==='/api/v1/documents/assignment/'+assignmentId),
      saveAssignment.click(),
    ]).then(([response])=>response).catch(async error=>{
      console.log('Assignment save diagnostics',key,await actor.page.locator('[role=alert]').allTextContents(),await editor.locator('[data-date-control]').evaluateAll(inputs=>inputs.map(input=>({value:input.value,valid:input.validity.valid,message:input.validationMessage}))));
      throw error;
    });
    assert.equal(assignmentResponse.status(),200,await assignmentResponse.text());
    assert.equal((await assignmentResponse.json()).data.fields.place,'Synthetic editable draft '+key);
    assert.equal(await editor.getByLabel('Tempat surat',{exact:true}).inputValue(),'Synthetic editable draft '+key);
    await navigate(actor,'Lesson Learned');await actor.page.getByRole('button',{name:/^Arsip dokumen \(/}).click();
    await actor.page.getByRole('button',{name:/^Zulu acceptance/}).click();
    await actor.page.getByText('Siap terbit',{exact:true}).first().waitFor();
    assert.equal(await actor.page.getByRole('button',{name:'Terbitkan',exact:true}).isEnabled(),allowed,'Answered checklist approval capability');
    if(!allowed)await actor.page.locator('#ll-approval-permission').waitFor();
    // FieldLabel includes the required marker in the accessible label.
    await actor.page.getByRole('textbox',{name:/^Disusun oleh/}).fill('Synthetic editable '+key);
    assert.equal(await actor.page.getByRole('button',{name:'Simpan draf',exact:true}).isEnabled(),true);
    const savedLesson=actor.page.waitForResponse(response=>response.request().method()==='PUT'&&new URL(response.url()).pathname==='/api/lessons/'+lessonId);
    await actor.page.getByRole('button',{name:'Simpan draf',exact:true}).click();
    const lessonResponse=await savedLesson;assert.equal(lessonResponse.status(),200,await lessonResponse.text());
    assert.equal((await lessonResponse.json()).data.preparedByName,'Synthetic editable '+key);
    await actor.page.getByText('Draf Lesson Learned disimpan.',{exact:true}).waitFor();
    await navigate(actor,'Proyek');
  }
  const staff=users.editor.surface.page;
  const editableLesson=await json(staff,'/api/lessons/'+lessonId);
  assert.equal((await api(staff,'/api/lessons/'+lessonId,'PUT',{expectedVersion:editableLesson.version,requestId:randomUUID(),status:'FINAL',data:editableLesson.data})).status,403,
    'Lesson finalization requires approval capability');
  assert.equal((await api(staff,'/api/meetings/'+meeting.id+'/finalize','POST',{version})).status,403);
  const assignment=await json(staff,'/api/v1/documents/assignment/'+assignmentId);
  assert.equal((await api(staff,'/api/v1/documents/assignment/'+assignmentId,'PUT',{version:assignment.version,data:assignment.data,publish:true})).status,403);
  const lesson=await json(staff,'/api/lessons/'+lessonId);
  assert.equal((await api(staff,'/api/lessons/'+lessonId,'PUT',{expectedVersion:lesson.version,requestId:randomUUID(),status:'FINAL',data:lesson.data})).status,403);
  report.protections.push({name:'ready meeting, assignment and Lesson approval controls plus server 403; editable drafts retained',status:'passed'});
}

function paginationFixture(){
  return {...phase5Fixture,filename:'phase5-synthetic-pagination.xlsx',rows:Array.from({length:24},(_,index)=>{
    const values=[...phase5Fixture.rows[0].values];values[0]=index+1;values[1]='QA-P5-P'+String(index+1).padStart(2,'0');
    values[2]=(index<14?'Batch match ':'Other page ')+String(24-index).padStart(2,'0');
    for(let col=10;col<=23;col++)values[col]=0;
    values[31]='Pagination previous '+index;values[32]='Pagination current '+index;return {row:index+2,values};
  })};
}
async function paginationFlow(surface,fixture){
  await navigate(surface,'Proyek');await publish(surface,fixture);await sortByName(surface);
  await primaryRegion(surface).getByRole('combobox',{name:'Baris per halaman',exact:true}).selectOption('10');
  const expected=[...fixture.rows].sort((a,b)=>String(a.values[2]).localeCompare(String(b.values[2]),'id')).map(row=>row.values[1]);
  const collected=[];let pageNumber=0;
  do{
    await table(surface).locator('tbody tr').first().waitFor();
    collected.push(...await codes(surface));pageNumber++;
    const next=primaryRegion(surface).getByRole('button',{name:'Halaman berikutnya',exact:true});
    if(await next.isDisabled())break;await next.click();
  }while(pageNumber<4);
  assert.equal(pageNumber,3);assert.deepEqual(collected,expected);
  verifyWorkbook(await exportWorkbook(surface),fixture,expected);
  await setQuery(surface,'Batch match');
  const filtered=expected.filter(code=>fixture.rows.find(row=>row.values[1]===code).values[2].startsWith('Batch match'));
  assert.deepEqual(await codes(surface),filtered.slice(0,10),'Changing filter returns to the first page');
  verifyWorkbook(await exportWorkbook(surface,true),fixture,filtered);
  const notification=surface.page.getByRole('button',{name:'Tutup notifikasi',exact:true});
  if(await notification.isVisible())await notification.click();
  const next=primaryRegion(surface).getByRole('button',{name:'Halaman berikutnya',exact:true});
  await next.scrollIntoViewIfNeeded();
  const pointer=await next.evaluate(button=>{
    const rect=button.getBoundingClientRect();const x=rect.x+rect.width/2,y=rect.y+rect.height/2;
    const hit=document.elementFromPoint(x,y);const overlay=hit?.closest('[aria-label]');
    return {viewport:{width:innerWidth,height:innerHeight},button:{x:rect.x,y:rect.y,width:rect.width,height:rect.height},
      unobstructed:Boolean(hit&&button.contains(hit)),hit:hit?{tag:hit.tagName,className:hit.getAttribute('class'),label:overlay?.getAttribute('aria-label')}:null};
  });
  report.pointerObservations.push({surface:surface.kind,control:'filtered next page',...pointer});
  await capture(surface,'admin','desktop','filtered-first-page');
  if(surface.kind==='published'){
    // The immutable original filter dock overlaps this footer at the tested
    // viewport. Verify its real keyboard path; do not force-click through it
    // or claim pointer acceptance for the original control.
    if(!pointer.unobstructed)report.limitations.push('Original v133 active filter dock obstructs the filtered Next button at 1440×1000; reference page transition is verified using keyboard focus and Enter.');
    assert.equal(await next.isEnabled(),true);await next.focus();await next.press('Enter');
  }else{
    await next.click();
    assert.equal(pointer.unobstructed,true,'Self-hosted filtered pagination must remain pointer accessible: '+JSON.stringify(pointer));
  }
  assert.deepEqual(await codes(surface),filtered.slice(10));
  await capture(surface,'admin','desktop','filtered-second-page');
  return {pages:pageNumber,codes:collected,filtered};
}

async function downloadedBook(page,trigger){
  const pending=page.waitForEvent('download');await trigger();
  const download=await pending,stream=await download.createReadStream();assert.ok(stream);
  const book=new ExcelJS.Workbook();await book.xlsx.load(await buffer(stream));return book;
}
function workbookGuide(book){
  const text=[];
  for(const sheet of book.worksheets)if(!['Data proyek','Proyek','Referensi'].includes(sheet.name))
    sheet.eachRow(row=>row.eachCell(cell=>text.push(cell.text)));
  return text.join('\n');
}
function masterTemplateContract(book,year){
  const sheet=book.getWorksheet('Data proyek');assert.ok(sheet,'Master Project uses the Data proyek sheet');
  const headers=sheet.getRow(1).values.slice(1);
  assert.equal(headers.length,33);
  sheet.eachRow({includeEmpty:false},(row,index)=>{if(index>1)assert.ok(row.values.slice(1).every(v=>v===undefined||v===null||v===''),'Master templates contain no invented project data');});
  assert.equal(sheet.getCell('AB2').dataValidation.type,'list');assert.equal(sheet.getCell('AB1001').dataValidation.type,'list');
  assert.ok(book.getWorksheet('Referensi'),'Reference sheet is provided');
  assert.deepEqual(headers,['No.','No project','Project Desc','Cust.','Div.','Pilar','Sub pilar','Periode awal','Periode akhir','Kont porsi '+year,'Real. Rev '+year,'Jan','Feb','Mar','Apr','Mei','Jun','Jul','Agu','Sep','Okt','Nov','Des','Stat. Proyek','Stat. Penagihan','Dok.','Usia Proyek','Risk','Sales','PM','Dept','Keterangan Minggu Lalu','Keterangan Saat Ini']);
  assert.equal(sheet.getColumn(2).numFmt,'@');
  for(const column of [8,9])assert.equal(sheet.getColumn(column).numFmt,'yyyy-mm-dd');
  for(let column=10;column<=23;column++)assert.equal(sheet.getColumn(column).numFmt,'#,##0.000000');
  const guide=workbookGuide(book);assert.match(guide,/Rp juta|juta Rupiah/i,'The Master template states its million-rupiah unit');
  return {headers,formats:sheet.columns.map(column=>column.numFmt??null),guide};
}
const nativeImportHeaders=['Nama proyek','Pilar','Pelanggan','Project Manager','Sales','Status','Tanggal mulai','Tanggal akhir',
  'Nilai kontrak (Rp)','Ketentuan penagihan','Jumlah sumber daya','Catatan SPK/PKS','Prognosa 2026 (Rp)','Realisasi 2026 (Rp)'];
const invoiceMonthLabels=['Januari','Februari','Maret','April','Mei','Juni','Juli','Agustus','September','Oktober','November','Desember'];
async function assertNativeWorkbookCells(surface,name){
  const row=table(surface).getByRole('row').filter({has:surface.page.getByRole('button',{name,exact:true})});await row.waitFor();
  for(const label of ['Kontrak porsi '+phase5Fixture.year,'Jan','Feb','Mar','Apr','Mei','Jun','Jul','Agu','Sep','Okt','Nov','Des'])
    assert.equal(await row.locator('td[data-label="'+label+'"]').innerText(),'—',name+' has no invented workbook amount: '+label);
  return row;
}
async function financialSummary(surface){
  const values=await primaryRegion(surface).locator('.snapshot-portfolio-summary .hero-number, .snapshot-portfolio-summary .overview-stat strong').allTextContents();
  assert.equal(values.length,5,'The complete source financial summary is available');return values;
}
async function currentProjectImportFlow(surface,fixture,historicalPublication){
  const {page}=surface,activePublication=surface.publication;
  const expectedCodes=[...fixture.rows].sort((a,b)=>String(a.values[2]).localeCompare(String(b.values[2]),'id')).map(row=>row.values[1]);
  await navigate(surface,'Proyek');await setQuery(surface,'');await sortByName(surface);
  await primaryRegion(surface).getByRole('combobox',{name:'Baris per halaman',exact:true}).selectOption('50');
  assert.deepEqual(await codes(surface),expectedCodes);await assertSingleProjectSurface(surface);
  const sourceBefore=(await pool.query('SELECT * FROM portfolio_snapshot_rows WHERE snapshot_id=$1 ORDER BY source_row',[activePublication.id])).rows;
  const summaryBefore=await financialSummary(surface);
  const manualName='ZZ F1 manual native',importedName='ZZZ F1 imported native';
  await page.goto(surface.origin+'/#projects');
  await page.locator('.page-heading').getByRole('button',{name:'Tambah Proyek',exact:true}).click();
  const form=page.getByRole('dialog',{name:'Tambah Proyek',exact:true});
  await form.locator('input[name=name]').fill(manualName);
  await form.locator('select[name=pillarId]').selectOption('pilar-infrastruktur-jaringan');
  await form.locator('input[name=value]').fill('1234567');
  await form.getByRole('button',{name:'Simpan proyek',exact:true}).click();await form.waitFor({state:'hidden'});
  await page.getByRole('region',{name:'Daftar proyek',exact:true}).getByRole('button',{name:manualName,exact:true}).click();
  const nativeDrawer=page.getByRole('dialog',{name:'Detail proyek',exact:true});
  await nativeDrawer.getByRole('heading',{name:manualName,exact:true}).waitFor();
  await nativeDrawer.getByRole('button',{name:'Ubah detail',exact:true}).click({trial:true});
  assert.equal(await nativeDrawer.getByRole('region',{name:'Keuangan '+fixture.year,exact:true}).count(),0,'A native drawer does not pretend to have workbook financial facts');
  await closeDrawer(nativeDrawer);
  await navigate(surface,'Dashboard');
  await primaryRegion(surface).getByRole('combobox',{name:'Baris per halaman',exact:true}).selectOption('50');
  await assertNativeWorkbookCells(surface,manualName);
  assert.deepEqual(await financialSummary(surface),summaryBefore,'Adding a native project does not change report-only financial metrics');
  await page.goto(surface.origin+'/#projects');
  const heading=page.locator('.page-heading');
  await heading.getByRole('button',{name:'Excel',exact:true}).click();
  const headerTemplate=await downloadedBook(page,()=>heading.getByRole('menuitem',{name:'Unduh template kosong (.xlsx)',exact:true}).click());
  const headerContract=masterTemplateContract(headerTemplate,fixture.year);
  await heading.getByRole('button',{name:'Excel',exact:true}).click();
  await heading.getByRole('menu',{name:'Excel',exact:true}).getByRole('menuitem',{name:'Impor Excel',exact:true}).click();
  const importer=page.getByRole('dialog',{name:'Impor Excel',exact:true});
  const mode=importer.getByLabel('Jenis impor',{exact:true});assert.equal(await mode.inputValue(),'portfolio');
  assert.deepEqual(await mode.locator('option').allTextContents(),['Master Project (Rp juta)','Proyek operasional (Rupiah)']);
  const importTemplate=await downloadedBook(page,()=>importer.getByRole('button',{name:'Unduh template Master Project',exact:true}).click());
  assert.deepEqual(masterTemplateContract(importTemplate,fixture.year),headerContract,'Both Master template entry points have the same schema, formats, units and active year');
  await mode.selectOption('operational');
  const nativeTemplate=await downloadedBook(page,()=>importer.getByRole('button',{name:'Unduh template proyek operasional',exact:true}).click());
  const nativeSheet=nativeTemplate.getWorksheet('Proyek');assert.ok(nativeSheet);
  assert.equal(nativeTemplate.getWorksheet('Data proyek'),undefined,'The native template is explicitly a different workbook format');
  assert.deepEqual(nativeSheet.getRow(1).values.slice(1),nativeImportHeaders);
  assert.match(workbookGuide(nativeTemplate),/angka Rupiah/,'The native template states raw Rupiah units');
  nativeSheet.getRow(2).values=[importedName,'IT Infrastructure','','','','Aktif','','',123456789,'',0,'F1 native import',34567890,23456789];
  const nativeBytes=Buffer.from(await nativeTemplate.xlsx.writeBuffer());
  await importer.getByLabel('Pilih file .xlsx',{exact:true}).setInputFiles({name:'f1-native-project.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:nativeBytes});
  await importer.getByText(/^1 baris dibaca · 1 data baru · 0 tidak valid · 0 referensi belum tersedia · 0 kemungkinan duplikat · 0 kosong$/).waitFor();
  await importer.getByRole('button',{name:'Lanjutkan ke konfirmasi',exact:true}).click();
  await page.getByRole('dialog',{name:'Konfirmasi impor proyek',exact:true}).getByRole('button',{name:'Simpan 1 proyek',exact:true}).click();
  await importer.getByText(/^1 berhasil · 0 gagal · 0 dilewati$/).waitFor();
  await importer.getByRole('button',{name:'Tutup',exact:true}).last().click();await importer.waitFor({state:'hidden'});
  await navigate(surface,'Dashboard');
  await primaryRegion(surface).getByRole('combobox',{name:'Baris per halaman',exact:true}).selectOption('50');
  await sortByName(surface);
  await primaryRegion(surface).locator('.pagination').getByText(new RegExp('dari '+(fixture.rows.length+2)+'$')).waitFor();
  await assertSingleProjectSurface(surface);await assertNativeWorkbookCells(surface,manualName);await assertNativeWorkbookCells(surface,importedName);
  assert.deepEqual(await financialSummary(surface),summaryBefore,'Native import amounts never enter or invalidate source financial metrics');
  const nativeAmounts=(await pool.query('SELECT contract_value,revenue_forecast,revenue_actual FROM projects WHERE name=$1',[importedName])).rows;
  assert.equal(nativeAmounts.length,1);
  assert.deepEqual([nativeAmounts[0].contract_value,nativeAmounts[0].revenue_forecast,nativeAmounts[0].revenue_actual].map(Number),[123456789,34567890,23456789],'Native import keeps raw Rupiah without multiplying by one million');
  verifyWorkbook(await exportWorkbook(surface),fixture,expectedCodes);

  await page.goto(surface.origin+'/#projects');
  await heading.getByRole('button',{name:'Excel',exact:true}).click();
  const currentBook=await downloadedBook(page,()=>heading.getByRole('menuitem',{name:'Unduh data proyek (.xlsx)',exact:true}).click());
  const currentSheet=currentBook.getWorksheet('Daftar Proyek');assert.ok(currentSheet,'Operational Rupiah amounts remain available alongside monitoring data');
  const monitoringSheet=currentBook.getWorksheet('Data proyek');assert.ok(monitoringSheet,'Current Master export contains the full monitoring layout');
  assert.deepEqual(monitoringSheet.getRow(1).values.slice(1),headerContract.headers);
  const monitoringRows=[];monitoringSheet.eachRow({includeEmpty:false},(row,index)=>{if(index>1)monitoringRows.push(row.values.slice(1));});
  const accessibleProjects=(await json(page,'/api/projects')).projects;
  const projectNames=accessibleProjects.map(project=>project.name??project.detail?.name);
  assert.deepEqual(monitoringRows.map(row=>row[2]).sort(),[...projectNames].sort(),'Monitoring export includes the same complete accessible project list as Master, including native projects retained from earlier snapshots');
  assert.equal(new Set(monitoringRows.map(row=>row[1])).size,monitoringRows.length,'Monitoring export does not duplicate project codes');
  const importedMonitoring=monitoringRows.find(row=>row[2]===importedName);assert.ok(importedMonitoring);
  const amountStart=headerContract.headers.indexOf('Kont porsi '+fixture.year);
  assert.equal(amountStart,9,'Canonical 33-column Master has contract in J and amounts through W');
  assert.ok(Array.from({length:14},(_,i)=>importedMonitoring[amountStart+i]).every(v=>v===undefined||v===null||v===''),'Native finance must not be confused with report-only monitoring amounts');
  for(const source of sourceBefore){
    const exported=monitoringRows.find(row=>row[1]===source.project_code);assert.ok(exported,'Monitoring export includes '+source.project_code);
    const reportAmount=value=>value===null?null:Number(value)/1_000_000;
    assert.deepEqual(Array.from({length:14},(_,i)=>exported[amountStart+i]??null),[source.contract_amount,source.actual_amount,...source.monthly_amounts].map(reportAmount),'Monitoring values preserve the active report and Rp juta units');
  }
  const currentHeaders=currentSheet.getRow(1).values.slice(1);
  assert.deepEqual([currentHeaders[7],currentHeaders[8],currentHeaders[13]],['Prognosa (Rp)','Realisasi (Rp)','Nilai kontrak (Rp)']);
  const currentRows=Array.from({length:currentSheet.actualRowCount-1},(_,index)=>currentSheet.getRow(index+2).values.slice(1));
  assert.deepEqual(currentRows.map(row=>row[2]).sort(),projectNames.sort(),'Master Project exports the accessible operational list');
  const importedExport=currentRows.find(row=>row[2]===importedName);assert.ok(importedExport);
  assert.deepEqual([importedExport[13],importedExport[7],importedExport[8]],[123456789,34567890,23456789],'The current-project export states and preserves full Rupiah values');
  assert.deepEqual((await pool.query('SELECT * FROM portfolio_snapshot_rows WHERE snapshot_id=$1 ORDER BY source_row',[activePublication.id])).rows,sourceBefore,'Native Add/import leaves immutable source rows unchanged');
  assert.deepEqual(await originalBytes(page,'/api/v1/projects/master-project-history/'+activePublication.id+'/file'),workbookBytes(fixture));

  await heading.getByRole('button',{name:'Excel',exact:true}).click();
  await heading.getByRole('menu',{name:'Excel',exact:true}).getByRole('menuitem',{name:'Impor Excel',exact:true}).click();
  assert.equal(await importer.getByLabel('Jenis impor',{exact:true}).inputValue(),'portfolio');
  await importer.getByLabel('Pilih file .xlsx',{exact:true}).setInputFiles({name:fixture.filename,mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:workbookBytes(fixture)});
  await importer.getByText(new RegExp('^'+fixture.rows.length+' baris valid · tahun '+fixture.year+'\\.$')).waitFor();
  assert.equal(await importer.getByLabel('Bulan cutoff',{exact:true}).inputValue(),String(activePublication.month),'Master import defaults to the active report cutoff before user edits');
  await importer.getByRole('region',{name:'Dampak publikasi',exact:true}).getByRole('heading',{name:new RegExp('^Pratinjau publikasi · '+invoiceMonthLabels[activePublication.month-1]+' '+fixture.year+' · revisi ')}).waitFor();
  await importer.getByRole('button',{name:'Batal',exact:true}).click();await importer.waitFor({state:'hidden'});

  const historical=await json(page,'/api/v1/projects/portfolio-snapshot?year='+historicalPublication.year+'&month='+historicalPublication.month+'&revision='+historicalPublication.revision);
  assert.deepEqual(historical.rows.map(row=>row.project_code),parityExpectations.sourceCodes,'Historical membership never acquires native projects added later');
  assert.deepEqual(await originalBytes(page,'/api/v1/projects/master-project-history/'+historicalPublication.id+'/file'),fixtureBytes,'Historical original workbook bytes remain unchanged');
  await navigate(surface,'Dashboard');
  assert.equal(await primaryRegion(surface).getByLabel('Periode snapshot',{exact:true}).count(),0);
  await primaryRegion(surface).getByRole('combobox',{name:'Baris per halaman',exact:true}).selectOption('50');
  await assertNativeWorkbookCells(surface,manualName);await assertNativeWorkbookCells(surface,importedName);
  await assertSingleProjectSurface(surface);
  report.workflowRegressions.push({name:'F1 native Add/import in one project table; report-only money/export; current-project export; immutable history',status:'passed'},
    {name:'F2 equivalent Master templates, distinct raw-Rupiah native template/import and active cutoff default',status:'passed'});
  console.log('F1/F2 browser regression passed: unified native project membership, source finance/history, templates, raw-Rupiah imports/exports and active cutoff.');
}

try{
  assert.ok(process.env.DATABASE_URL,'DATABASE_URL is required; this acceptance must not silently skip.');
  await mkdir(evidence,{recursive:true});
  report.reference=JSON.parse(await readFile(resolve(referenceDist,'ACCEPTANCE-PROVENANCE.json'),'utf8'));
  assert.equal(report.reference.commit,'def87cdf2d2556a78178f790c91b386a264ec280');
  storage=await mkdtemp(resolve(tmpdir(),'shockwave-phase5-'));process.env.STORAGE_DIR=storage;process.env.ASSISTANT_AI='off';delete process.env.OPENAI_API_KEY;
  process.env.CLAMAV_ENABLED='true';
  scanner=createServer(socket=>{
    let packet=Buffer.alloc(0),offset=10;socket.on('error',()=>{});
    socket.on('data',chunk=>{
      packet=Buffer.concat([packet,chunk]);
      while(packet.length>=offset+4){const length=packet.readUInt32BE(offset);if(packet.length<offset+4+length)return;offset+=4+length;
        if(!length){scans++;socket.end('stream: OK\0');return;}}
    });
  });
  await new Promise(resolve=>scanner.listen(0,'127.0.0.1',resolve));
  process.env.CLAMAV_HOST='127.0.0.1';process.env.CLAMAV_PORT=String(scanner.address().port);
  db=new Pool({connectionString:process.env.DATABASE_URL});schema='test_'+randomUUID().replaceAll('-','');await db.query('CREATE SCHEMA '+schema);
  pool=new Pool({connectionString:process.env.DATABASE_URL,options:'-c search_path='+schema+',public'});await migrate(pool);
  const password=randomUUID();const passwordHash=await argon2.hash(password);
  await pool.query("INSERT INTO master_units(name,code) VALUES('Project Management Office','PMO') ON CONFLICT DO NOTHING");
  const qaUnit=(await pool.query("SELECT id FROM master_units WHERE lower(btrim(code))='pmo'")).rows[0].id;
  const users={admin:(await pool.query("INSERT INTO users(email,name,password_hash,role) VALUES('phase5-admin@example.test','Phase 5 Admin',$1,'admin') RETURNING id,email",[passwordHash])).rows[0]};
  for(const role of roles){
    const menus=role.key==='denied-menu'?['dashboard','projects','finance']:serverMenus;
    const group=(await pool.query('INSERT INTO access_groups(name,menus,can_edit,can_approve,master_unit_id) VALUES($1,$2,$3,$4,$5) RETURNING id',[role.name,menus,role.edit,role.approve,qaUnit])).rows[0].id;
    users[role.key]=(await pool.query('INSERT INTO users(email,name,password_hash,role,access_group_id,master_unit_id) VALUES($1,$2,$3,$4,$5,$6) RETURNING id,email',
      ['phase5-'+role.key+'@example.test',role.name,passwordHash,role.edit?'pm':'viewer',group,qaUnit])).rows[0];users[role.key].group=group;
  }
  const restrictedGroup=(await pool.query("INSERT INTO access_groups(name,menus,can_edit,can_approve,master_unit_id) VALUES('Phase 5 Restricted',$1,true,false,$2) RETURNING id",[serverMenus.filter(menu=>menu!=='finance'),qaUnit])).rows[0].id;
  users.restricted=(await pool.query("INSERT INTO users(email,name,password_hash,role,access_group_id,master_unit_id) VALUES('phase5-restricted@example.test','Phase 5 Restricted',$1,'pm',$2,$3) RETURNING id,email",[passwordHash,restrictedGroup,qaUnit])).rows[0];
  await pool.query("INSERT INTO master_entries(kind,name) VALUES('pm','Synthetic manager Z'),('pm','Synthetic manager A')");
  for (const [index, {values}] of phase5Fixture.rows.entries()){
    await pool.query("INSERT INTO master_entries(kind,name,code) VALUES('customer',$1,$2)",[values[4],'PHASE5-'+index]);
    await pool.query("INSERT INTO master_entries(kind,name) VALUES('sales',$1)",[values[27]]);
  }
  await pool.query('INSERT INTO corporate_targets(year,amount,weights) VALUES($1,$2,$3)',[phase5Fixture.year,phase5Fixture.target.amount,[0,0,10000,0]]);
  app=await createApp(pool);app.use(express.static(resolve(workspace,'dist-self-hosted')));await app.listen(0,'127.0.0.1');
  const productionOrigin=await app.getUrl();process.env.APP_ORIGIN=productionOrigin;
  const referenceApp=express();referenceApp.get('/__acceptance_bootstrap__',(_req,res)=>res.type('html').send('<!doctype html><title>Synthetic acceptance bootstrap</title>'));
  referenceApp.use(express.static(referenceDist));referenceServer=await new Promise(resolve=>{const server=referenceApp.listen(0,'127.0.0.1',()=>resolve(server))});
  const publishedOrigin='http://127.0.0.1:'+referenceServer.address().port;
  const previewState={loggedIn:false,failures:0,blockedUntil:0,expires:0,password:publicReferenceLogin.digest,preferences:{theme:'light',accent:'shockwave',collapsed:false},
    meetings:[],documents:{},importedProjects:[],activeWorkbookProjectIds:[],activePortfolioPeriod:{year:2027,month:9},corporateTargets:[phase5Fixture.target],
    groups:roles.map(role=>({id:users[role.key].group,name:role.name,menus:role.menus,edit:role.edit})),
    people:[],
    masterEntries:[{id:'phase5-master-z',kind:'pm',name:'Synthetic manager Z',code:'',unitId:'',shortName:'',userId:'',active:true},
      {id:'phase5-master-a',kind:'pm',name:'Synthetic manager A',code:'',unitId:'',shortName:'',userId:'',active:true}],previewMasterInitialized:true};
  browser=await chromium.launch({executablePath:process.env.BROWSER_EXECUTABLE_PATH||undefined,headless:true,args:['--no-sandbox']});
  const published=await newPage('published',publishedOrigin,publicReferenceLogin.email,publicReferenceLogin.password,previewState);
  // Let the original worker create role accounts using its own unchanged
  // schema and authentication implementation. No legacy credential hashing
  // is introduced into the self-hosted server or the acceptance harness.
  for(const role of roles)await json(published.page,'/api/v1/workspace/users','POST',{
    name:role.name,email:users[role.key].email,password:publicReferenceLogin.password,groupId:users[role.key].group},201);
  const production=await newPage('self-hosted',productionOrigin,users.admin.email,password,undefined,true);
  await publish(published);await publish(production);
  const projects=new Map((await pool.query('SELECT code,id FROM projects ORDER BY code DESC')).rows.map(row=>[row.code,row.id]));
  assert.deepEqual([...projects.keys()],parityExpectations.sourceCodes);
  for(const role of roles)for(const projectId of projects.values())await pool.query('INSERT INTO project_members(project_id,user_id) VALUES($1,$2)',[projectId,users[role.key].id]);
  await pool.query('INSERT INTO project_members(project_id,user_id) VALUES($1,$2)',[projects.get('QA-P5-A'),users.restricted.id]);
  const originalRows=(await pool.query('SELECT * FROM portfolio_snapshot_rows WHERE snapshot_id=$1 ORDER BY source_row',[production.publication.id])).rows;
  const publishedCore=await coreFlow(published),productionCore=await coreFlow(production);
  assert.deepEqual(productionCore,publishedCore,'Actual downloaded workbooks match the independent literal fixture and original v133');
  assert.deepEqual((await pool.query('SELECT * FROM portfolio_snapshot_rows WHERE snapshot_id=$1 ORDER BY source_row',[production.publication.id])).rows,originalRows);
  report.comparisons.push({name:'desktop/mobile table, drawer, live notes, reload, raw Excel, filtered Excel and unchanged original workbook',status:'passed'});
  const referenceScope=await commonScope(published),productionScope=await commonScope(production);
  // Canonical PATCH appends the edited record to importedProjects. After the
  // real note edit/reload above, its choices therefore change insertion order.
  // Phase 4 intentionally keeps the self-hosted workflow's workbook order.
  for(const key of ['assignment','risk']){
    assert.deepEqual(referenceScope[key],['Alpha acceptance','Zulu acceptance']);
    assert.deepEqual(productionScope[key],['Zulu acceptance','Alpha acceptance']);
    assert.deepEqual(new Set(productionScope[key]),new Set(referenceScope[key]),'Common picker business membership stays equal');
  }
  assert.deepEqual(productionScope.lessons,['Zulu acceptance','Alpha acceptance']);
  assert.deepEqual(referenceScope.lessons,['Shockwave PMO','Alpha acceptance','Zulu acceptance']);
  report.comparisons.push({name:'common picker membership; explicit edit-order, Lesson/P009 and MOM differences',status:'passed',published:referenceScope,selfHosted:productionScope});
  const savedPreview=await readPreviewState(published.page);savedPreview.loggedIn=false;delete savedPreview.sessionUser;
  for(const role of roles){
    const referenceRole=await newPage('published',publishedOrigin,users[role.key].email,publicReferenceLogin.password,savedPreview);
    // Default layout is unified for every role. For literal v133 behavior comparisons,
    // explicitly select the prior standard report layout after verifying the new default.
    const productionRole=await newPage('self-hosted',productionOrigin,users[role.key].email,password);users[role.key].surface=productionRole;
    await productionRole.page.getByRole('heading',{name:'Project Management',level:1,exact:true}).waitFor();
    await productionRole.page.evaluate(()=>sessionStorage.setItem('shockwave:dashboard-layout','standard'));
    await productionRole.page.reload();
    productionRole.standard=true;
    await productionRole.page.getByRole('heading',{name:'Dashboard',level:1,exact:true}).waitFor();
    assert.deepEqual(await matchedRole(productionRole,role),await matchedRole(referenceRole,role));
    report.comparisons.push({name:'matched '+role.key+' role on desktop/mobile',status:'passed'});
  }
  const restricted=await newPage('self-hosted',productionOrigin,users.restricted.email,password);
  await selfHostedProtections(production,restricted,users,projects);
  const historicalPublication=production.publication;
  const large=paginationFixture();
  const productionPagination=await paginationFlow(production,large),referencePagination=await paginationFlow(published,large);
  assert.deepEqual(productionPagination,referencePagination);
  report.comparisons.push({name:'24-row three-page sort/filter/full-result export',status:'passed',...productionPagination});
  await currentProjectImportFlow(production,large,historicalPublication);
  assert.equal(scans,2,'Both self-hosted source uploads used the scanner protocol');
  assert.deepEqual(failures,[],'No uncaught browser error or unexpected external request');
  report.status='passed';console.log('Phase 5 actual canonical-v133 browser differential passed: '+report.comparisons.length+' comparisons, '+report.protections.length+' production protections.');
}catch(error){
  report.status='failed';report.error=error?.stack||String(error);
  for(const [index,context] of contexts.entries())for(const [tab,page] of context.pages().entries()){
    const name='failure-context-'+(index+1)+'-page-'+(tab+1)+'.png';
    try{await page.screenshot({path:resolve(evidence,name),animations:'disabled'});report.screenshots.push(name);}catch{}
  }
  throw error;
}finally{
  report.browserErrors=failures;await mkdir(evidence,{recursive:true});await writeFile(resolve(evidence,'acceptance-result.json'),JSON.stringify(report,null,2)+'\n');
  await Promise.allSettled(contexts.map(context=>context.close()));if(browser)await browser.close();
  if(referenceServer)await new Promise(resolve=>referenceServer.close(resolve));if(app)await app.close();if(scanner)await new Promise(resolve=>scanner.close(resolve));
  if(pool)await pool.end();if(db){if(schema)await db.query('DROP SCHEMA '+schema+' CASCADE');await db.end();}
  if(storage)await rm(storage,{recursive:true,force:true});
  for(const [key,value] of Object.entries(originalEnv)){if(value===undefined)delete process.env[key];else process.env[key]=value;}
}
