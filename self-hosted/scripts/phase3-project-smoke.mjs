import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {buffer} from 'node:stream/consumers';

const requireWorkspace=createRequire(new URL('../../workspace-app/package.json',import.meta.url));
const ExcelJS=requireWorkspace('exceljs');

// CI executes many authenticated scenarios in one process/session. Start this
// independent phase in a fresh server-side fixed-minute budget, without
// raising the production rate limit or changing the browser's fixture clock.
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function freshRateWindow(label){
  const wait=60_000-Date.now()%60_000+250;
  console.info('Phase 3 '+label+': waiting '+Math.ceil(wait/1000)+'s for the next rate window.');
  await sleep(wait);
  return Date.now();
}

function retryAfterMs(value){
  const seconds=Number(value);
  return Number.isInteger(seconds)&&seconds>=1&&seconds<=60?seconds*1000+250:undefined;
}

// Uses the real deployed UI and downloads. The caller supplies an isolated,
// integrated two-project publication and its unchanged uploaded workbook.
export async function verifyPhase3ProjectParity({page,snapshot,projectHeader,pool,origin,period,sourceRows,originalBytes}){
  const expectedSource=sourceRows.map(row=>Array.isArray(row)?row:row.values);
  assert.equal(expectedSource.length,2);
  for(const values of expectedSource)assert.equal(values.length,34);
  const sourceByCode=new Map(expectedSource.map(values=>[String(values[1]),values]));
  assert.deepEqual([...sourceByCode.keys()].sort(),['QA-V133','QA-V133-B']);
  assert.equal(period.year,2027);assert.equal(period.month,9);assert.equal(period.revision,4);
  let rateWindow=await freshRateWindow('start');

  const periodSelector=snapshot.getByRole('combobox',{name:'Periode snapshot',exact:true});
  assert.equal(await periodSelector.count(),0);
  assert.equal((await pool.query('SELECT snapshot_id FROM portfolio_active_publication WHERE singleton')).rows[0].snapshot_id,period.id);
  const reset=snapshot.getByRole('button',{name:'Reset filter portofolio',exact:true});
  if(await reset.isEnabled())await reset.click();
  const table=snapshot.locator('table.data-table');
  const rowFor=code=>table.getByRole('row').filter({has:page.getByRole('cell',{name:code,exact:true})});
  await rowFor('QA-V133-B').waitFor();
  const codes=async()=>table.locator('tbody tr td[data-label="Nomor proyek"]').allTextContents();
  async function expectOrder(expected){
    await table.locator('tbody tr').first().getByRole('cell',{name:expected[0],exact:true}).waitFor();
    assert.deepEqual((await codes()).map(value=>value.trim()),expected,'Table rows follow the selected full-result sort');
  }
  async function sortAscending(label){
    const button=table.getByRole('button',{name:'Urutkan menurut '+label,exact:true});
    if(await button.locator('..').getAttribute('aria-sort')!=='ascending')await button.click();
    if(await button.locator('..').getAttribute('aria-sort')!=='ascending')await button.click();
    assert.equal(await button.locator('..').getAttribute('aria-sort'),'ascending');
  }
  async function exportWorkbook(){
    const [download]=await Promise.all([
      page.waitForEvent('download'),
      projectHeader.getByRole('button',{name:'Ekspor Excel',exact:true}).click(),
    ]);
    assert.match(download.suggestedFilename(),/\.xlsx$/);
    const stream=await download.createReadStream();assert.ok(stream);
    const book=new ExcelJS.Workbook();await book.xlsx.load(await buffer(stream));
    const sheet=book.getWorksheet('Data proyek');assert.ok(sheet,'Downloaded workbook keeps its importable Data proyek sheet');
    return {book,sheet};
  }
  const expectedHeaders=[
    'No.','No project','Nama project','Alias','Customer','Divisi','Pilar','Sub pilar','Perode awal','Perode akhir',
    'Kontrak porsi 2027','Realisasi revenue','Jan','Feb','Mar','Apr','Mei','Jun','Jul','Agu','Sep','Okt','Nov','Des',
    'Status proyek','Status penagihan','Kelengkapan dokumen','Sales','Pm','Department','Conclusion',
    'Keterangan Minggu Lalu','Keterangan Saat Ini','Catatan SPK / PKS',
  ];
  function verifySchema(sheet,expectedCodes){
    assert.equal(sheet.actualColumnCount,34,'Column preferences never truncate the workbook schema');
    assert.deepEqual(sheet.getRow(1).values.slice(1),expectedHeaders);
    assert.equal(sheet.actualRowCount,expectedCodes.length+1);
    assert.deepEqual(expectedCodes.map((_,index)=>sheet.getCell(index+2,2).value),expectedCodes,'Excel order matches table and drawer order');
    assert.deepEqual(expectedCodes.map((_,index)=>sheet.getCell(index+2,1).value),expectedCodes.map((_,index)=>index+1));
    for(let index=0;index<expectedCodes.length;index++){
      assert.equal(typeof sheet.getCell(index+2,2).value,'string','Workbook project IDs remain text');
      for(let col=11;col<=24;col++)assert.equal(sheet.getCell(index+2,col).numFmt,'#,##0.00');
    }
  }
  function exportedRow(sheet,code){
    let result;
    sheet.eachRow((row,index)=>{if(index>1&&row.getCell(2).value===code)result=row});
    assert.ok(result,'Expected exported project '+code);return result;
  }
  const storedBefore=(await pool.query('SELECT * FROM portfolio_snapshot_rows WHERE snapshot_id=$1 ORDER BY source_row',[period.id])).rows;
  assert.deepEqual(storedBefore.map(row=>[...row.source_values,...(row.source_extra_values??[])]),expectedSource);
  async function verifyOriginal(){
    const response=await page.request.get(origin+'/api/v1/projects/master-project-history/'+period.id+'/file');
    assert.equal(response.status(),200);assert.deepEqual(await response.body(),Buffer.from(originalBytes));
  }
  await verifyOriginal();

  // A directly opened linked project must respect the selected report and scope.
  const fallback=page.getByRole('region',{name:'Daftar proyek',exact:true});
  assert.equal(await page.getByRole('button',{name:'Kelola proyek operasional',exact:true}).count(),0);
  assert.equal(await page.getByRole('button',{name:'Kembali ke portofolio',exact:true}).count(),0);
  assert.equal(await fallback.count(),0,'A ready report does not render a duplicate fallback list');
  assert.equal(await page.locator('main table.data-table:visible').count(),1);
  const query=snapshot.getByRole('searchbox',{name:'Cari proyek portofolio',exact:true});
  await query.fill('Workbook split QA B');await query.press('Escape');
  await rowFor('QA-V133').waitFor({state:'hidden'});
  assert.deepEqual((await codes()).map(value=>value.trim()),['QA-V133-B']);
  const openOperation=async(code,action)=>{
    const linked=(await pool.query('SELECT project_id FROM portfolio_snapshot_rows WHERE snapshot_id=$1 AND project_code=$2',[period.id,code])).rows[0].project_id;
    assert.ok(linked);
    const eye=rowFor(code).getByRole('link',{name:/^Buka Detail Operasional/});
    assert.equal(await eye.getAttribute('href'),'#operations/'+encodeURIComponent(linked)+'/detail');
    await action();
    await page.waitForURL(url=>url.hash==='#operations/'+encodeURIComponent(linked)+'/detail');
    const detail=page.locator('.ops-project-identity');
    await detail.getByRole('heading',{name:String(sourceByCode.get(code)[2]),exact:true}).waitFor();
    assert.equal(await page.getByRole('tab',{name:'Detail',exact:true}).getAttribute('aria-selected'),'true');
    assert.equal(await page.getByRole('dialog',{name:'Detail proyek',exact:true}).count(),0);
    return detail;
  };
  const returnDashboard=async()=>{await page.getByRole('button',{name:'Dashboard',exact:true}).click();await rowFor('QA-V133-B').waitFor();};
  const scopedDetail=await openOperation('QA-V133-B',()=>rowFor('QA-V133-B').getByRole('button',{name:'Workbook split QA B',exact:true}).click());
  assert.equal(await scopedDetail.getByText('Nomor proyek',{exact:true}).locator('..').locator('dd').innerText(),'QA-V133-B');
  await returnDashboard();
  // A separate page replaces the old drawer. Reapply the filter on return, then
  // verify scope and that the publication did not change during navigation.
  await query.fill('Workbook split QA B');await query.press('Escape');await rowFor('QA-V133').waitFor({state:'hidden'});
  assert.equal(await snapshot.isVisible(),true);
  assert.equal(await page.getByRole('region',{name:'Snapshot portofolio keuangan',exact:true}).count(),1);
  assert.equal(await page.locator('main table.data-table:visible').count(),1);
  await rowFor('QA-V133-B').waitFor();
  assert.equal(await query.inputValue(),'Workbook split QA B');
  assert.equal(await periodSelector.count(),0);
  assert.equal((await pool.query('SELECT snapshot_id FROM portfolio_active_publication WHERE singleton')).rows[0].snapshot_id,period.id);
  assert.deepEqual((await codes()).map(value=>value.trim()),['QA-V133-B']);
  assert.equal(await fallback.count(),0);
  await reset.click();await rowFor('QA-V133').waitFor();

  await sortAscending('Nama proyek');
  await expectOrder(['QA-V133','QA-V133-B']);
  await sortAscending('Kontrak porsi 2027');
  const ordered=['QA-V133-B','QA-V133'];
  await expectOrder(ordered);

  // Hide a presentation column through the real control; export remains full.
  const columns=snapshot.getByRole('button',{name:'Atur kolom',exact:true});
  await columns.click();
  const choices=page.locator('.floating-popover[aria-label="Atur kolom"]');
  assert.equal(await choices.getByRole('checkbox',{name:'Alias',exact:true}).count(),0,'Retired Alias cannot be enabled');
  await choices.getByRole('checkbox',{name:'Divisi',exact:true}).uncheck();
  await choices.getByRole('searchbox',{name:'Cari Atur kolom',exact:true}).press('Escape');
  await choices.waitFor({state:'hidden'});
  assert.equal(await table.locator('th').filter({has:page.getByRole('button',{name:'Urutkan menurut Divisi',exact:true})}).count(),0);
  const initialExport=await exportWorkbook();
  verifySchema(initialExport.sheet,ordered);
  for(const code of ordered){
    const row=exportedRow(initialExport.sheet,code),source=sourceByCode.get(code);
    for(let index=10;index<=23;index++)assert.equal(row.getCell(index+1).value,source[index],'Financial source precision is unchanged for '+code+' column '+index);
    assert.ok(row.getCell(9).value instanceof Date);assert.equal(row.getCell(9).value.toISOString().slice(0,10),'2027-01-01');
    assert.ok(row.getCell(10).value instanceof Date);assert.equal(row.getCell(10).value.toISOString().slice(0,10),'2027-12-31');
  }
  assert.equal(exportedRow(initialExport.sheet,'QA-V133').getCell(14).value,-0.001,'A negative residual remains a real numeric cell after export');
  await columns.click();await choices.getByRole('checkbox',{name:'Divisi',exact:true}).check();
  await choices.getByRole('searchbox',{name:'Cari Atur kolom',exact:true}).press('Escape');
  await choices.waitFor({state:'hidden'});

  const projectDialog=page.getByRole('dialog',{name:'Detail proyek',exact:true});
  assert.equal(await fallback.count(),0,'Linked project activation does not require a separate operational table');
  const detailB=await openOperation('QA-V133-B',()=>rowFor('QA-V133-B').getByRole('cell',{name:'QA-V133-B',exact:true}).click());
  const financeB=detailB.getByRole('region',{name:'Keuangan 2027',exact:true});
  await financeB.waitFor();
  assert.equal(await detailB.getByRole('table',{name:'Rincian invoice bulanan 2027',exact:true}).locator('tbody tr').count(),12);
  await detailB.locator('.project-id').filter({hasText:'QA-V133-B · Snapshot September 2027 · revisi 4'}).waitFor();
  assert.match(await financeB.getByText('Realisasi periode',{exact:true}).locator('..').locator('dd').innerText(),/^2(?:,00)?$/);
  await returnDashboard();await sortAscending('Kontrak porsi 2027');await expectOrder(ordered);
  const detailA=await openOperation('QA-V133',()=>rowFor('QA-V133').getByRole('button',{name:'Workbook split QA',exact:true}).click());
  const financeA=detailA.getByRole('region',{name:'Keuangan 2027',exact:true});await financeA.waitFor();
  assert.match(await financeA.getByText('Realisasi periode',{exact:true}).locator('..').locator('dd').innerText(),/^20(?:,00)?$/);
  assert.equal(await detailA.getByText('Tanggal mulai kontrak',{exact:true}).locator('..').locator('dd').innerText(),'2027-01-01');
  await returnDashboard();await sortAscending('Kontrak porsi 2027');await expectOrder(ordered);

  assert.equal(await snapshot.getByRole('button',{name:/^Lihat workbook/}).count(),0);

  // Disclosure is itself interactive and must not activate the enclosing row.
  const residual=rowFor('QA-V133').locator('td[data-label="Feb"] details.portfolio-money-note');
  await residual.getByText('≈ 0',{exact:false}).waitFor();
  const residualSummary=residual.locator('summary');
  assert.equal(await residualSummary.getAttribute('aria-label'),'Nilai asli -1.000 sebelum pembulatan.');
  await residualSummary.click();
  await residual.getByText('Nilai asli -1.000 sebelum pembulatan.',{exact:true}).waitFor();
  assert.equal(await projectDialog.count(),0);
  assert.equal(new URL(page.url()).hash,'#dashboard','Disclosure must not activate direct navigation');
  await residualSummary.click();

  // Verify keyboard activation on Dashboard before editing live notes in Master Project.
  await openOperation('QA-V133',async()=>{await rowFor('QA-V133').focus();await rowFor('QA-V133').press('Enter');});
  await page.goto(origin+'/#projects');
  await page.getByRole('heading',{level:1,name:'Proyek',exact:true}).waitFor();
  await page.getByRole('region',{name:'Daftar proyek',exact:true}).getByRole('button',{name:'Workbook split QA',exact:true}).click();
  const weekly=projectDialog.getByRole('region',{name:'Keterangan mingguan',exact:true});
  await weekly.getByRole('button',{name:'Ubah keterangan mingguan',exact:true}).click();
  const editor=page.getByRole('dialog',{name:'Ubah keterangan mingguan',exact:true});
  const edited={lastWeek:'Phase 3 previous week from UI',currentWeek:'Phase 3 current week from UI'};
  await editor.getByRole('textbox',{name:'Keterangan Minggu Lalu',exact:true}).fill(edited.lastWeek);
  await editor.getByRole('textbox',{name:'Keterangan Saat Ini',exact:true}).fill(edited.currentWeek);
  // Keep a fresh budget for the critical write if earlier UI work took most
  // of the minute. Never blindly repeat mutations on transport errors or 5xx.
  if(Date.now()-rateWindow>=45_000)rateWindow=await freshRateWindow('before weekly-note save');
  const projectId=(await pool.query('SELECT id FROM projects WHERE code=$1',['QA-V133'])).rows[0].id;
  const weeklyState=async()=>(await pool.query('SELECT * FROM project_weekly_notes WHERE project_id=$1',[projectId])).rows;
  const beforeSave=await weeklyState();
  async function saveNotes(){
    const [response]=await Promise.all([
      page.waitForResponse(response=>response.request().method()==='PATCH'&&new URL(response.url()).pathname.endsWith('/projects/'+projectId+'/weekly-notes')),
      editor.getByRole('button',{name:'Simpan keterangan',exact:true}).click(),
    ]);
    return response;
  }
  let response=await saveNotes();
  if(response.status()===429){
    // This exact middleware rejection and unchanged DB row demonstrate the
    // controller did not mutate anything. Respect Retry-After once, then
    // re-submit the still-visible form and verify the exact same request.
    assert.equal((await response.json()).message,'Batas permintaan tercapai. Coba lagi sebentar.');
    const wait=retryAfterMs(response.headers()['retry-after']);
    assert.ok(wait,'Rate-limited weekly-note save must include bounded Retry-After');
    assert.deepEqual(await weeklyState(),beforeSave,'Rejected weekly-note mutation must leave DB unchanged');
    const rejected=response.request().postDataJSON();
    await editor.waitFor({state:'visible'});
    assert.equal(await editor.getByRole('textbox',{name:'Keterangan Minggu Lalu',exact:true}).inputValue(),edited.lastWeek);
    assert.equal(await editor.getByRole('textbox',{name:'Keterangan Saat Ini',exact:true}).inputValue(),edited.currentWeek);
    console.info('Phase 3 weekly-note save rejected by rate limiter; retrying once after '+Math.ceil(wait/1000)+'s.');
    await sleep(wait);
    rateWindow=Date.now();
    response=await saveNotes();
    assert.deepEqual(response.request().postDataJSON(),rejected,'Retry must send identical weekly-note payload and baseline');
  }
  assert.equal(response.status(),200,await response.text());
  await editor.waitFor({state:'hidden'});await weekly.getByText(edited.currentWeek,{exact:true}).waitFor();
  await projectDialog.getByRole('button',{name:'Tutup',exact:true}).last().click();
  await projectDialog.waitFor({state:'hidden'});
  // Verify the saved notes against a fresh dashboard load, independent of the editor's local state.
  // Even when the write succeeded, a near-boundary burst can throttle the
  // fresh dashboard's GET bootstrap. Pace before this critical read, then
  // permit one reload only when all observed failures are explicit GET 429s.
  if(Date.now()-rateWindow>=45_000)await freshRateWindow('before fresh dashboard read');
  await page.getByRole('button',{name:'Dashboard',exact:true}).click();
  await page.waitForURL('**/#dashboard');
  const reloadFailures=[];
  const trackReload=response=>{
    const path=new URL(response.url()).pathname;
    if(path.startsWith('/api/')&&response.status()>=400)reloadFailures.push({
      path,method:response.request().method(),status:response.status(),retryAfter:response.headers()['retry-after'],
    });
  };
  page.on('response',trackReload);
  try{
    await page.reload();
    try{await projectHeader.waitFor()}catch(error){
      const waits=reloadFailures.map(failure=>failure.method==='GET'&&failure.status===429?retryAfterMs(failure.retryAfter):undefined);
      if(!waits.length||waits.some(wait=>!wait))throw error;
      const wait=Math.max(...waits);
      console.info('Phase 3 dashboard GET bootstrap throttled; retrying once after '+Math.ceil(wait/1000)+'s.');
      await sleep(wait);
      await page.reload();
      await projectHeader.waitFor();
    }
  }catch(error){
    const route=await page.evaluate(()=>({hash:location.hash,heading:[...document.querySelectorAll('h1')].map(el=>el.textContent),alerts:[...document.querySelectorAll('[role=alert]')].map(el=>el.textContent)}));
    console.error('Phase 3 dashboard reload diagnostic',JSON.stringify({route,reloadFailures}));
    throw error;
  }finally{page.off('response',trackReload)}
  await rowFor('QA-V133-B').waitFor();
  await sortAscending('Kontrak porsi 2027');
  await rowFor('QA-V133').getByRole('cell',{name:edited.currentWeek,exact:true}).waitFor();
  const activeExport=await exportWorkbook();verifySchema(activeExport.sheet,ordered);
  const editedRow=exportedRow(activeExport.sheet,'QA-V133');
  assert.equal(editedRow.getCell(32).value,edited.lastWeek);assert.equal(editedRow.getCell(33).value,edited.currentWeek);
  assert.equal(editedRow.getCell(14).value,-0.001);
  assert.deepEqual((await pool.query('SELECT * FROM portfolio_snapshot_rows WHERE snapshot_id=$1 ORDER BY source_row',[period.id])).rows,storedBefore,'Editing live notes never rewrites immutable source rows');
  await verifyOriginal();

  const history=await page.request.get(origin+'/api/v1/projects/portfolio-snapshot?year=2027&month=9&revision=2');
  assert.equal(history.status(),200,await history.text());
  const historical=await history.json();
  assert.deepEqual(historical.rows.map(row=>row.project_code),['QA-V133']);
  assert.notEqual(historical.rows[0].source_values[32],edited.currentWeek,'Historical revisions never inherit current operational notes');
  assert.equal((await pool.query('SELECT snapshot_id FROM portfolio_active_publication WHERE singleton')).rows[0].snapshot_id,period.id);
  await rowFor('QA-V133-B').waitFor();
  await sortAscending('Nama proyek');await expectOrder(['QA-V133','QA-V133-B']);
  assert.equal(await projectDialog.count(),0);
  assert.equal(await reset.isEnabled(),false);
  console.log('Phase 3 table/drawer/Excel parity: sort, UUID navigation, disclosure, precision, live-note export and immutable historical sources passed.');
}
