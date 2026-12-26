// Run from workspace-app with Playwright installed locally or PLAYWRIGHT_MODULE set to its package path.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {createServer} from 'vite';
const require=createRequire(import.meta.url);
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const fixture='/@fs/'+resolve('scripts/fixtures/master-projects.tsx').replaceAll('\\','/');
const server=await createServer({mode:'self-hosted',server:{host:'127.0.0.1',port:0,strictPort:true},plugins:[{name:'master-project-test-page',configureServer(server){server.middlewares.use('/__master-project-test',async(req,res)=>{res.setHeader('Content-Type','text/html');res.end(await server.transformIndexHtml('/__master-project-test','<!doctype html><html><body><div id="root"></div><script type="module" src="'+fixture+'"></script></body></html>'));});}}]});
let browser;
try{
  await server.listen();
  const origin='http://127.0.0.1:'+server.httpServer.address().port;
  browser=await chromium.launch({headless:true});
  const page=await browser.newPage({viewport:{width:1440,height:900}});
  const snapshot={id:'synthetic-snapshot',year:2026,month:12,revision:1,created_at:'2026-12-26T00:00:00.000Z',is_active:true};
  const workbookRow=(id,alias,ordinal)=>{
    const source_values=Array(34).fill(null);source_values[2]='Workbook '+id;source_values[3]=alias;source_values[4]='Contoh A';source_values[5]='Divisi Uji';source_values[6]='IT Infrastructure';source_values[24]='Aktif';source_values[30]='BAU';
    return {source_row:ordinal,project_code:'QA-'+ordinal,project_id:id,link_state:'linked',source_values,contract_amount:'123456789',actual_amount:'1234567',monthly_amounts:Array(12).fill('1234567'),paid_through_cutoff:'1234567'};
  };
  const rows=[workbookRow('synthetic-a','SYNTHETIC_AUTHORIZED_ALIAS',2),workbookRow('synthetic-outside','SYNTHETIC_FORBIDDEN_ALIAS',3)];
  await page.route('**/api/v1/**',async route=>{
    assert.equal(route.request().method(),'GET');
    const path=new URL(route.request().url()).pathname;
    const json=path.endsWith('/portfolio-periods')?[snapshot]:path.endsWith('/portfolio-snapshot')?{snapshot,scope:'visible',rows}: {};
    await route.fulfill({json});
  });
  const errors=[]; page.on('pageerror',error=>errors.push(error.message));
  for(const finance of [false,true]){
    await page.goto(origin+'/__master-project-test?finance='+(finance?'1':'0'));
    const heading=page.locator('.page-heading').filter({has:page.getByRole('heading',{name:'Proyek',exact:true})});
    await heading.getByRole('button',{name:'Excel',exact:true}).click();
    const excelMenu=heading.getByRole('menu',{name:'Excel',exact:true});
    assert.equal(await excelMenu.getByRole('menuitem',{name:'Impor Excel',exact:true}).count(),finance?1:0,'Only admin may import');
    assert.equal(await excelMenu.getByRole('menuitem',{name:'Unduh data proyek (.xlsx)',exact:true}).count(),1);
    assert.equal(await excelMenu.getByRole('menuitem',{name:'Unduh template kosong (.xlsx)',exact:true}).count(),1);
    if(finance){
      await excelMenu.getByRole('menuitem',{name:'Impor Excel',exact:true}).click();
      const importer=page.getByRole('dialog',{name:'Impor Excel'});
      await importer.waitFor();
      await importer.getByLabel('Jenis impor',{exact:true}).selectOption('operational');
      await importer.getByRole('button',{name:'Unduh template proyek operasional',exact:true}).waitFor();
      await importer.getByRole('button',{name:'Tutup',exact:true}).first().click();
      await importer.waitFor({state:'hidden'});
    }else await page.keyboard.press('Escape');
    const table=page.getByRole('region',{name:'Daftar proyek'}).getByRole('table');
    await table.getByText('Synthetic A',{exact:true}).waitFor();
    const headers=()=>table.locator('thead th').allTextContents();
    const present=await headers();
    for(const label of ['Project Desc','Nomor proyek','Dept','Subpilar','Periode awal','Periode akhir','Project Manager','Sales','Tindakan'])assert.ok(present.some(text=>text.includes(label)),label+' missing');
    for(const label of ['Realisasi revenue','Kontrak porsi','Jan','Risk'])assert.equal(present.some(text=>text.includes(label)),finance,label+' exposure');
    if(finance){try{await table.getByText('SYNTHETIC_AUTHORIZED_ALIAS',{exact:true}).waitFor({timeout:6000})}catch(e){console.error('DEBUG',errors,await page.locator('body').innerText());throw e}}
    else assert.equal(await table.getByText('SYNTHETIC_AUTHORIZED_ALIAS',{exact:true}).count(),0);
    assert.equal(await table.getByText('SYNTHETIC_FORBIDDEN_ALIAS',{exact:true}).count(),0);
    assert.equal(await table.getByText('Synthetic B',{exact:true}).count(),1,'Unmatched operational project preserved');
    await page.getByRole('button',{name:/Atur kolom/}).click();
    const dialog=page.getByRole('dialog');
    const sales=dialog.getByRole('checkbox',{name:'Sales',exact:true});
    assert.ok(await sales.isChecked()); await sales.uncheck();
    await dialog.getByRole('button',{name:'Terapkan'}).click();
    assert.ok(!(await headers()).some(text=>text.includes('Sales')));
    await page.getByRole('button',{name:/Atur kolom/}).click();
    const before=await dialog.getByRole('region',{name:'Urutan kolom'}).locator('.project-table-column-order').allTextContents();
    const handles=dialog.locator('.data-table-column-grip');
    await handles.nth(0).dragTo(dialog.locator('.project-table-column-order').nth(2),{targetPosition:{x:12,y:25}});
    const after=await dialog.getByRole('region',{name:'Urutan kolom'}).locator('.project-table-column-order').allTextContents();
    assert.notDeepEqual(before,after);
    await dialog.getByRole('button',{name:'Terapkan'}).click();
    const reordered=await headers(); assert.notDeepEqual(reordered,present.filter(text=>!text.includes('Sales')));
    const toggle=page.getByRole('button',{name:'Lihat full view'});
    await toggle.click();
    assert.equal(await page.getByRole('button',{name:'Kembali ke tampilan normal'}).getAttribute('aria-pressed'),'true');
    await page.keyboard.press('Escape');
    await toggle.waitFor();
    assert.equal(await toggle.getAttribute('aria-pressed'),'false');
    await page.reload(); await table.getByText('Synthetic A',{exact:true}).waitFor(); if(finance)await table.getByText('SYNTHETIC_AUTHORIZED_ALIAS',{exact:true}).waitFor();
    assert.deepEqual(await headers(),reordered,'Layout persisted after reload');
  }
  assert.deepEqual(errors,[]);
  console.log('Master Projects role, all columns, hide and reorder, Full View, persistence passed.');
}finally{await browser?.close();await server.close();}
