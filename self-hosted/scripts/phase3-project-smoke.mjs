import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {buffer} from 'node:stream/consumers';

const requireWorkspace=createRequire(new URL('../../workspace-app/package.json',import.meta.url));
const ExcelJS=requireWorkspace('exceljs');

// Uses the real deployed UI and downloads. The caller supplies an isolated,
// integrated two-project publication and its unchanged uploaded workbook.
export async function verifyPhase3ProjectParity({page,snapshot,projectHeader,pool,origin,period,sourceRows,originalBytes}){
  const expectedSource=sourceRows.map(row=>Array.isArray(row)?row:row.values);
  assert.equal(expectedSource.length,2);
  for(const values of expectedSource)assert.equal(values.length,34);
  const sourceByCode=new Map(expectedSource.map(values=>[String(values[1]),values]));
  assert.deepEqual([...sourceByCode.keys()].sort(),['QA-V133','QA-V133-B']);
  assert.equal(period.year,2027);assert.equal(period.month,9);assert.equal(period.revision,4);

  const periodSelector=snapshot.getByRole('combobox',{name:'Periode snapshot',exact:true});
  assert.equal(await periodSelector.inputValue(),period.id);
  const reset=snapshot.getByRole('button',{name:'Reset filter portofolio',exact:true});
  if(await reset.isEnabled())await reset.click();
  const table=snapshot.locator('table.data-table');
  const rowFor=code=>table.getByRole('row').filter({has:page.getByRole('button',{name:'Detail proyek '+code,exact:true})});
  await rowFor('QA-V133-B').waitFor();
  const codes=async()=>table.locator('tbody tr td[data-label="No project"]').allTextContents();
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
  async function exportWorkbook(filtered=false){
    await projectHeader.getByRole('button',{name:'Unduh Excel',exact:true}).click();
    const event=page.waitForEvent('download');
    await projectHeader.getByRole('menuitem',{name:filtered?'Data laporan terfilter (.xlsx)':'Data laporan (.xlsx)',exact:true}).click();
    const download=await event;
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

  // The one project surface opens editable linked details directly and keeps
  // the selected report and filter when the drawer closes.
  const fallback=page.getByRole('region',{name:'Daftar proyek',exact:true});
  assert.equal(await page.getByRole('button',{name:'Kelola proyek operasional',exact:true}).count(),0);
  assert.equal(await page.getByRole('button',{name:'Kembali ke portofolio',exact:true}).count(),0);
  assert.equal(await fallback.count(),0,'A ready report does not render a duplicate fallback list');
  assert.equal(await page.locator('main table.data-table:visible').count(),1);
  const query=snapshot.getByRole('searchbox',{name:'Cari proyek portofolio',exact:true});
  await query.fill('Workbook split QA B');await query.press('Escape');
  await rowFor('QA-V133').waitFor({state:'hidden'});
  assert.deepEqual((await codes()).map(value=>value.trim()),['QA-V133-B']);
  await rowFor('QA-V133-B').getByRole('button',{name:'Workbook split QA B',exact:true}).click();
  const scopedDrawer=page.getByRole('dialog',{name:'Detail proyek',exact:true});
  await scopedDrawer.getByRole('heading',{name:'Workbook split QA B',exact:true}).waitFor();
  assert.equal(await scopedDrawer.getByRole('button',{name:'Ubah detail',exact:true}).isEnabled(),true,'Linked projects remain editable from the unified list');
  const scopedNavigation=scopedDrawer.getByRole('navigation',{name:'Navigasi detail proyek',exact:true});
  await scopedNavigation.getByText('1 dari 1',{exact:true}).waitFor();
  assert.equal(await scopedNavigation.getByRole('button',{name:'Proyek sebelumnya',exact:true}).isDisabled(),true);
  assert.equal(await scopedNavigation.getByRole('button',{name:'Proyek berikutnya',exact:true}).isDisabled(),true);
  await scopedDrawer.getByRole('button',{name:'Tutup',exact:true}).last().click();
  await scopedDrawer.waitFor({state:'hidden'});
  assert.equal(await snapshot.isVisible(),true);
  assert.equal(await page.getByRole('region',{name:'Snapshot portofolio keuangan',exact:true}).count(),1);
  assert.equal(await page.locator('main table.data-table:visible').count(),1);
  await rowFor('QA-V133-B').waitFor();
  assert.equal(await query.inputValue(),'Workbook split QA B');
  assert.equal(await periodSelector.inputValue(),period.id);
  assert.deepEqual((await codes()).map(value=>value.trim()),['QA-V133-B']);
  assert.equal(await fallback.count(),0);
  await reset.click();await rowFor('QA-V133').waitFor();

  await sortAscending('Nama proyek');
  await expectOrder(['QA-V133','QA-V133-B']);
  await sortAscending('Realisasi workbook');
  const ordered=['QA-V133-B','QA-V133'];
  await expectOrder(ordered);

  // Hide a presentation column through the real control; export remains full.
  const columns=snapshot.getByRole('button',{name:'Atur kolom',exact:true});
  await columns.click();
  const choices=page.locator('.floating-popover[aria-label="Atur kolom"]');
  await choices.getByRole('checkbox',{name:'Alias',exact:true}).uncheck();
  await choices.getByRole('searchbox',{name:'Cari Atur kolom',exact:true}).press('Escape');
  await choices.waitFor({state:'hidden'});
  assert.equal(await table.locator('th').filter({has:page.getByRole('button',{name:'Urutkan menurut Alias',exact:true})}).count(),0);
  const initialExport=await exportWorkbook();
  verifySchema(initialExport.sheet,ordered);
  for(const code of ordered){
    const row=exportedRow(initialExport.sheet,code),source=sourceByCode.get(code);
    for(let index=10;index<=23;index++)assert.equal(row.getCell(index+1).value,source[index],'Financial source precision is unchanged for '+code+' column '+index);
    assert.ok(row.getCell(9).value instanceof Date);assert.equal(row.getCell(9).value.toISOString().slice(0,10),'2027-01-01');
    assert.ok(row.getCell(10).value instanceof Date);assert.equal(row.getCell(10).value.toISOString().slice(0,10),'2027-12-31');
  }
  assert.equal(exportedRow(initialExport.sheet,'QA-V133').getCell(14).value,-0.001,'A negative residual remains a real numeric cell after export');
  await columns.click();await choices.getByRole('checkbox',{name:'Alias',exact:true}).check();
  await choices.getByRole('searchbox',{name:'Cari Atur kolom',exact:true}).press('Escape');
  await choices.waitFor({state:'hidden'});

  const projectDialog=page.getByRole('dialog',{name:'Detail proyek',exact:true});
  assert.equal(await fallback.count(),0,'Linked drawer activation does not require a separate operational table');
  await rowFor('QA-V133-B').getByRole('cell',{name:'QA-V133-B',exact:true}).click();
  await projectDialog.getByRole('heading',{name:'Workbook split QA B',exact:true}).waitFor();
  const finance=projectDialog.getByRole('region',{name:'Keuangan 2027',exact:true});
  await finance.waitFor();
  assert.equal(await finance.getByRole('table',{name:'Rincian invoice bulanan 2027',exact:true}).locator('tbody tr').count(),12);
  await projectDialog.locator('.project-id').filter({hasText:'QA-V133-B · Snapshot September 2027 · revisi 4'}).waitFor();
  const firstActual=finance.locator('dl > div').filter({has:page.getByText('Realisasi periode',{exact:true})}).locator('dd');
  assert.match(await firstActual.innerText(),/^Rp 2(?:,00)? juta$/);
  const nav=projectDialog.getByRole('navigation',{name:'Navigasi detail proyek',exact:true});
  assert.equal(await nav.getByRole('button',{name:'Proyek sebelumnya',exact:true}).isDisabled(),true);
  await nav.getByText('1 dari 2',{exact:true}).waitFor();
  await nav.getByRole('button',{name:'Proyek berikutnya',exact:true}).click();
  await projectDialog.getByRole('heading',{name:'Workbook split QA',exact:true}).waitFor();
  await nav.getByText('2 dari 2',{exact:true}).waitFor();
  assert.equal(await nav.getByRole('button',{name:'Proyek berikutnya',exact:true}).isDisabled(),true);
  assert.match(await firstActual.innerText(),/^Rp 20(?:,00)? juta$/);
  await projectDialog.getByRole('region',{name:'Informasi workbook',exact:true}).getByText('1 Jan 2027',{exact:true}).waitFor();
  await projectDialog.getByRole('button',{name:'Tutup',exact:true}).last().click();
  await projectDialog.waitFor({state:'hidden'});

  await rowFor('QA-V133-B').getByRole('button',{name:'Lihat workbook QA-V133-B',exact:true}).click();
  const workbookDialog=page.getByRole('dialog',{name:'Detail proyek workbook',exact:true});
  await workbookDialog.getByRole('heading',{name:'Workbook split QA B',exact:true}).waitFor();
  const workbookNav=workbookDialog.getByRole('navigation',{name:'Navigasi detail workbook',exact:true});
  assert.equal(await workbookNav.getByRole('button',{name:'Proyek workbook sebelumnya',exact:true}).isDisabled(),true);
  await workbookNav.getByText('1 dari 2',{exact:true}).waitFor();
  await workbookNav.getByRole('button',{name:'Proyek workbook berikutnya',exact:true}).click();
  await workbookDialog.getByRole('heading',{name:'Workbook split QA',exact:true}).waitFor();
  await workbookNav.getByText('2 dari 2',{exact:true}).waitFor();
  assert.equal(await workbookNav.getByRole('button',{name:'Proyek workbook berikutnya',exact:true}).isDisabled(),true);
  assert.equal(await workbookDialog.getByRole('button',{name:'Ubah detail',exact:true}).count(),0);
  await workbookDialog.getByRole('button',{name:'Tutup',exact:true}).last().click();
  await workbookDialog.waitFor({state:'hidden'});

  // Disclosure is itself interactive and must not activate the enclosing row.
  const residual=rowFor('QA-V133').locator('td[data-label="Februari"] details.portfolio-money-note');
  await residual.getByText('≈ Rp 0',{exact:false}).waitFor();
  const residualSummary=residual.locator('summary');
  assert.equal(await residualSummary.getAttribute('aria-label'),'Nilai asli -Rp 1.000');
  await residualSummary.click();
  await residual.getByText('Nilai asli -Rp 1.000 sebelum pembulatan ke juta rupiah.',{exact:true}).waitFor();
  assert.equal(await projectDialog.count(),0);assert.equal(await workbookDialog.count(),0);
  await residualSummary.click();

  // A keyboard row activation opens the same linked drawer and edits only live notes.
  await rowFor('QA-V133').focus();await rowFor('QA-V133').press('Enter');
  await projectDialog.getByRole('heading',{name:'Workbook split QA',exact:true}).waitFor();
  const weekly=projectDialog.getByRole('region',{name:'Keterangan mingguan',exact:true});
  await weekly.getByRole('button',{name:'Ubah keterangan mingguan',exact:true}).click();
  const editor=page.getByRole('dialog',{name:'Ubah keterangan mingguan',exact:true});
  const edited={lastWeek:'Phase 3 previous week from UI',currentWeek:'Phase 3 current week from UI'};
  await editor.getByRole('textbox',{name:'Keterangan Minggu Lalu',exact:true}).fill(edited.lastWeek);
  await editor.getByRole('textbox',{name:'Keterangan Saat Ini',exact:true}).fill(edited.currentWeek);
  const responseEvent=page.waitForResponse(response=>response.request().method()==='PATCH'&&new URL(response.url()).pathname.endsWith('/weekly-notes'));
  await editor.getByRole('button',{name:'Simpan keterangan',exact:true}).click();
  const response=await responseEvent;assert.equal(response.status(),200,await response.text());
  await editor.waitFor({state:'hidden'});await weekly.getByText(edited.currentWeek,{exact:true}).waitFor();
  const originalCurrent=String(sourceByCode.get('QA-V133')[32]);
  await projectDialog.getByRole('region',{name:'Keterangan workbook',exact:true}).getByText(originalCurrent,{exact:true}).waitFor();
  await projectDialog.getByRole('button',{name:'Tutup',exact:true}).last().click();
  await rowFor('QA-V133').getByRole('cell',{name:edited.currentWeek,exact:true}).waitFor();
  const activeExport=await exportWorkbook();verifySchema(activeExport.sheet,ordered);
  const editedRow=exportedRow(activeExport.sheet,'QA-V133');
  assert.equal(editedRow.getCell(32).value,edited.lastWeek);assert.equal(editedRow.getCell(33).value,edited.currentWeek);
  assert.equal(editedRow.getCell(14).value,-0.001);
  assert.deepEqual((await pool.query('SELECT * FROM portfolio_snapshot_rows WHERE snapshot_id=$1 ORDER BY source_row',[period.id])).rows,storedBefore,'Editing live notes never rewrites immutable source rows');
  await verifyOriginal();

  const historicalOption=periodSelector.getByRole('option',{name:'September 2027 · revisi 2',exact:true});
  const historicalId=await historicalOption.getAttribute('value');assert.ok(historicalId);
  const history=(await pool.query('SELECT source_values||source_extra_values AS values FROM portfolio_snapshot_rows WHERE snapshot_id=$1 ORDER BY source_row',[historicalId])).rows;
  assert.equal(history.length,1);assert.equal(history[0].values[1],'QA-V133');
  await periodSelector.selectOption(historicalId);
  await snapshot.getByText('Revisi historis · bukan versi aktif',{exact:true}).waitFor();
  await rowFor('QA-V133-B').waitFor({state:'hidden'});await rowFor('QA-V133').waitFor();
  const historicalExport=await exportWorkbook();verifySchema(historicalExport.sheet,['QA-V133']);
  const historicalRow=exportedRow(historicalExport.sheet,'QA-V133');
  assert.equal(historicalRow.getCell(32).value,history[0].values[31]);
  assert.equal(historicalRow.getCell(33).value,history[0].values[32]);
  assert.notEqual(historicalRow.getCell(33).value,edited.currentWeek,'Historical exports never inherit current operational notes');
  assert.deepEqual((await pool.query('SELECT source_values||source_extra_values AS values FROM portfolio_snapshot_rows WHERE snapshot_id=$1 ORDER BY source_row',[historicalId])).rows,history);

  await periodSelector.selectOption(period.id);
  await snapshot.getByText('Versi workbook aktif',{exact:true}).waitFor();
  await rowFor('QA-V133-B').waitFor();
  await sortAscending('Nama proyek');await expectOrder(['QA-V133','QA-V133-B']);
  assert.equal(await projectDialog.count(),0);assert.equal(await workbookDialog.count(),0);
  assert.equal(await reset.isEnabled(),false);
  console.log('Phase 3 table/drawer/Excel parity: sort, UUID navigation, disclosure, precision, live-note export and immutable historical sources passed.');
}
