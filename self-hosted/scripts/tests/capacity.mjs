// Run on disposable CI Compose data only. Both login and fixture projects are synthetic.
import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {chromium} from 'playwright';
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
    await page.getByRole('button',{name:'Impor Excel',exact:true}).first().click();
    const dialog=page.getByRole('dialog',{name:'Impor Excel'});
    const pending=page.waitForEvent('download');
    await dialog.getByRole('button',{name:'Unduh templat Excel'}).click();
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
  await bast.goto(origin);
  await bast.getByRole('button',{name:'BAST',exact:true}).first().click();
  await bast.getByRole('tab',{name:'BAST Pekerjaan'}).click();
  await bast.getByRole('button',{name:'Muat contoh',exact:true}).click();
  const confirm=bast.getByRole('dialog').getByRole('button',{name:'Muat contoh',exact:true});
  if(await confirm.count()) await confirm.click();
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
  await phase('done');
} finally {await browser.close();}
