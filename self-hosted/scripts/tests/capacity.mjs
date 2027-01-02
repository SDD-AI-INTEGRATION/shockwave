// Run on disposable CI Compose data only. Both login and fixture projects are synthetic.
import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {chromium} from 'playwright';
import {loadTest} from '../load-test.mjs';
import ExcelJS from '../../../workspace-app/node_modules/exceljs/excel.js';

const origin='http://localhost:8080';
const browser=await chromium.launch({headless:true});
try {
  const ctx=await browser.newContext();
  const page=await ctx.newPage();
  await page.goto(origin);
  await page.locator('#login-id').fill('capacity@example.test');
  await page.locator('#login-password').fill(process.env.ADMIN_PASSWORD);
  await page.getByRole('button',{name:'Masuk',exact:true}).click();
  await page.getByRole('heading',{name:'Proyek',exact:true}).waitFor();
  async function imports(prefix) {
    const heading=page.locator('.page-heading').filter({has:page.getByRole('heading',{name:'Proyek',exact:true})});
    await heading.getByRole('button',{name:'Excel',exact:true}).click();
    await heading.getByRole('menu',{name:'Excel',exact:true}).getByRole('menuitem',{name:'Impor Excel',exact:true}).click();
    const dialog=page.getByRole('dialog',{name:'Impor Excel'});
    await dialog.waitFor();
    const mode=dialog.getByLabel('Jenis impor',{exact:true});
    if(await mode.count())await mode.selectOption('operational');
    const pending=page.waitForEvent('download');
    await dialog.getByRole('button',{name:'Unduh template proyek operasional',exact:true}).click();
    const book=new ExcelJS.Workbook();
    await book.xlsx.readFile(await (await pending).path());
    const sheet=book.getWorksheet('Proyek');
    const pillar=book.getWorksheet('Referensi').getCell('A2').text;
    for(let i=0;i<65;i++){
      sheet.getCell(i+2,1).value=prefix+' '+i;
      sheet.getCell(i+2,2).value=pillar;
    }
    await dialog.locator('input[type=file]').setInputFiles({name:'uji.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:Buffer.from(await book.xlsx.writeBuffer())});
    await dialog.getByRole('button',{name:'Lanjutkan ke konfirmasi'}).click();
    await page.getByRole('button',{name:'Simpan 65 proyek'}).click();
    await dialog.getByText('65 berhasil',{exact:true}).waitFor();
    await dialog.getByRole('button',{name:'Tutup',exact:true}).last().click();
  }
  const bast=await ctx.newPage();
  await bast.goto(origin+'/#bast');
  await bast.getByRole('heading',{name:'BAST',exact:true}).waitFor();
  const bastSelectors=bast.locator('.bast-template-selectors select');
  await bastSelectors.nth(0).selectOption('Managed Service');
  await bastSelectors.nth(1).selectOption('pekerjaan');
  const editor=bast.getByRole('region',{name:'Isi dokumen',exact:true});
  const fields={
    'Nama proyek':'Uji kapasitas BAST',
    'Tanggal dokumen':'30/11/2026',
    'Periode dokumen':'November 2026',
    'Periode pelaksanaan pekerjaan':'November 2026',
    'Perusahaan penyedia':'PT Penyedia Sintetis',
    'Uraian pekerjaan 1':'Pekerjaan sintetis untuk pengujian ekspor PDF',
    'Periode/Hasil 1':'Selesai November 2026',
    'Perusahaan Pihak Pertama':'PT Pelanggan Sintetis',
    'Penanda tangan Pihak Pertama':'Penguji Pelanggan',
    'Jabatan Pihak Pertama':'Manajer Pengujian',
    'Nama penanda tangan':'Penguji Penyedia',
    'Jabatan penanda tangan':'Manajer Proyek',
  };
  for(const [label,value] of Object.entries(fields)){
    await editor.getByRole('textbox',{name:label,exact:true}).fill(value);
  }
  assert.equal(await bast.getByRole('button',{name:'Terbitkan Dokumen',exact:true}).isDisabled(),true,'Confirm the reviewed document before publishing');
  await editor.getByRole('checkbox',{name:/Saya mengonfirmasi isi/}).check();
  await bast.waitForFunction(()=>Array.from(document.querySelectorAll('.document-page-source .ba-managed-detail tbody td')).some(cell=>cell.textContent?.trim()==='Selesai November 2026'));
  assert.equal(await bast.getByRole('button',{name:'Terbitkan Dokumen',exact:true}).isEnabled(),true);
  const [draftResponse]=await Promise.all([
    bast.waitForResponse(response=>response.request().method()==='PUT'&&new URL(response.url()).pathname.startsWith('/api/v1/documents/bast/')),
    bast.getByRole('button',{name:'Simpan draf',exact:true}).click(),
  ]);
  assert.equal(draftResponse.status(),200,await draftResponse.text());
  const saved=await draftResponse.json();
  assert.equal(saved.version,1);
  assert.equal(saved.data.fields.work,'Uji kapasitas BAST');
  assert.equal(saved.data.htmlData.fields.managedLayout,'reviewed-v1');
  assert.equal(saved.data.htmlData.fields.managedConfirmed,'yes');
  assert.deepEqual(saved.data.billing,[]);
  assert.equal(saved.data.htmlData.rows.managedWorkRows[0].result,'Selesai November 2026');
  async function exportPdf() {
    await bast.getByRole('button',{name:'Unduh',exact:true}).click();
    const pending=bast.waitForEvent('download');
    await bast.getByRole('menuitem',{name:/PDF/}).click();
    assert.equal((await readFile(await (await pending).path())).subarray(0,5).toString(),'%PDF-');
  }
  const phase=p=>writeFile(process.env.PHASE_FILE,p);
  await phase('import');await imports('Kapasitas A');
  await phase('bast');await exportPdf();
  const projects=await (await ctx.request.get(origin+'/api/projects')).json();
  const project=(Array.isArray(projects)?projects:projects.projects)[0];
  const pdf=await readFile(process.env.FIXTURE_PDF);
  async function ocr() {
    const response=await ctx.request.post(origin+'/api/projects/'+project.id+'/documents',{headers:{Origin:origin,'Content-Type':'application/pdf','X-File-Name':'synthetic.pdf'},data:pdf});
    assert.equal(response.status(),201);
    const {id}=await response.json();
    for(let n=0;n<120;n++){
      const state=await (await ctx.request.get(origin+'/api/documents/'+id)).json();
      const status=(state.document??state).status;
      if(status==='needs_review')return;
      assert.notEqual(status,'failed');
      await new Promise(r=>setTimeout(r,1000));
    }
    throw Error('OCR did not finish the synthetic PDF');
  }
  await phase('ocr');await ocr();
  await phase('combined');await Promise.all([imports('Kapasitas B'),exportPdf(),ocr()]);
  await phase('load');
  const session=(await ctx.cookies()).find(c=>c.name==='sw_session');
  assert.ok(session,'Authenticated session must exist');
  const load=await loadTest(origin,session.name+'='+session.value,{requests:100,concurrency:10});
  console.log(JSON.stringify({load}));
  assert.equal(load.failures,0);
  assert.ok(load.p95_ms<=2000,'p95 exceeds the existing 2000 ms local target');
  const root=await ctx.request.get(origin+'/');
  const policy=root.headers()['content-security-policy']??'';
  assert.ok(policy.includes("object-src 'none'"));
  assert.ok(policy.includes("frame-ancestors 'none'"));
  assert.ok(!policy.includes("'unsafe-eval'"));
  const operations=await ctx.request.get(origin+'/fase-1/operations.html');
  assert.ok((operations.headers()['content-security-policy']??'').includes("frame-ancestors 'self'"));
  assert.equal((await page.request.get(origin+'/api/health')).status(),200);
  await phase('done');
} finally {await browser.close();}
