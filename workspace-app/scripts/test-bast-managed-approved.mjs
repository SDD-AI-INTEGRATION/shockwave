import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {mkdir} from 'node:fs/promises';
import {createServer} from 'vite';
const require=createRequire(import.meta.url),{chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const fixtures={paper:'/@fs/'+resolve('scripts/fixtures/bast-managed-approved.tsx').replaceAll('\\','/'),editor:'/@fs/'+resolve('scripts/fixtures/lesson-manager-form.tsx').replaceAll('\\','/')};
const server=await createServer({mode:'self-hosted',cacheDir:'node_modules/.vite-bast-managed',server:{host:'127.0.0.1',port:0,strictPort:true},plugins:[{name:'ba-managed-fixture',configureServer(server){for(const name of Object.keys(fixtures))server.middlewares.use('/__ba-'+name,async(req,res)=>{res.setHeader('Content-Type','text/html');res.end(await server.transformIndexHtml('/__ba-'+name,'<!doctype html><html><body><div id="root"></div><script type="module" src="'+fixtures[name]+'"></script></body></html>'));});}}]});
let browser;
try{
 await server.listen();const origin='http://127.0.0.1:'+server.httpServer.address().port;
 browser=await chromium.launch({headless:true});const page=await browser.newPage({viewport:{width:1440,height:950}});
 await page.route('**/api/**',route=>route.request().method()==='GET'?route.fulfill({json:[]}):route.abort());
 const kinds=['pekerjaan','onboarding','sla'];
 for(const kind of kinds){
  await page.goto(origin+'/__ba-paper?kind='+kind);
  const src=page.locator('.document-page-source .ba-managed-reviewed');await src.waitFor({state:'attached'});
  assert.deepEqual(await page.evaluate(()=>window.managedIssues()),[]);
  assert.equal(await src.getAttribute('data-managed-layout'),'reviewed-v1');
  await page.locator('[data-preview-page="1"] canvas').waitFor({state:'visible'});
  assert.equal(await page.locator('[data-preview-page]').count(),1,kind+' representative A4 page');
  assert.equal(await page.locator('.document-page-source article').getAttribute('data-page-margin'),'25.4');
  const box=await page.locator('[data-preview-page="1"]').boundingBox();assert.ok(Math.abs(box.width/box.height-210/297)<.012);
  assert.equal(await src.locator('.ba-reviewed-signatures td').count(),2);
  assert.ok((await src.locator('.ba-reviewed-party').first().innerText()).includes('Ari QA'));
  assert.ok((await src.locator('.ba-reviewed-party').last().innerText()).includes('Nina QA'));
  assert.ok((await src.locator('.ba-reviewed-signatures td').first().innerText()).includes('Ari QA'));
  assert.ok((await src.locator('.ba-reviewed-signatures td').last().innerText()).includes('Nina QA'));
  const text=await src.locator('.ba-reviewed-content').innerText();assert.ok(!text.includes('SPK/DEMO')&&!text.includes('PKS/DEMO'));
  const expected=kind==='pekerjaan'?['November - Desember 2026','Layanan periode Desember']:kind==='onboarding'?['Personel Contoh A','Personel Contoh B']:['99,5','97'];
  for(const s of expected)assert.ok(text.includes(s),s);
  assert.equal(await src.locator('mark').count(),0);
  if(process.env.BA_PREVIEW_SCREENSHOTS){await mkdir(process.env.BA_PREVIEW_SCREENSHOTS,{recursive:true});await page.locator('[data-preview-page="1"] canvas').screenshot({path:resolve(process.env.BA_PREVIEW_SCREENSHOTS,kind+'.png')});}
  const word=await page.evaluate(()=>window.managedWordXml());
  const wordText=await page.evaluate(xml=>{
    const doc=new DOMParser().parseFromString(xml,'application/xml');
    if(doc.getElementsByTagName('parsererror').length)throw new Error('Invalid Word XML');
    return Array.from(doc.getElementsByTagNameNS('http://schemas.openxmlformats.org/wordprocessingml/2006/main','t'),node=>node.textContent??'').join('');
  },word);
  assert.ok(word.includes('w:top="1440"')&&word.includes('w:bottom="1440"')&&word.includes('w:left="1440"')&&word.includes('w:right="1440"'));
  assert.ok(word.includes('w:w="11906"')&&word.includes('w:h="16838"')&&word.includes('w:ascii="Arial"'));
  assert.ok(wordText.includes('Ari QA')&&wordText.includes('Nina QA')&&wordText.includes('PIHAK PERTAMA')&&wordText.includes('PIHAK KEDUA'));
  assert.ok(!word.includes('w:highlight'));assert.ok(word.match(/<w:tbl>/g).length>=3);
  for(const s of expected)assert.ok(wordText.includes(s),'Word '+s);
  console.log(kind+' one-page A4, independent parties, detail table and Word verified');
 }
 await page.goto(origin+'/__ba-paper?kind=onboarding&long=1');
 await page.locator('[data-preview-page="1"] canvas').waitFor({state:'visible'});
 assert.ok(await page.locator('[data-preview-page]').count()>1);
 assert.equal(await page.locator('.document-page-source .ba-managed-detail tbody tr').count(),35);
 assert.ok((await page.evaluate(()=>window.managedWordXml())).includes('Personel 35'));
 await page.goto(origin+'/__ba-editor?kind=bast');const selectors=page.locator('.bast-template-selectors select');
 await selectors.nth(0).selectOption('Managed Service');
 for(const kind of kinds){
  await selectors.nth(1).selectOption(kind);await page.locator('.document-page-source .ba-managed-reviewed').waitFor({state:'attached'});
  assert.equal(await page.getByText('Konfirmasi isi',{exact:true}).count(),1);
  assert.equal(await page.getByRole('button',{name:'Terbitkan Dokumen',exact:true}).isDisabled(),true);
  assert.equal(await page.getByLabel('Nomor ST',{exact:true}).count(),1);
  assert.equal(await page.getByLabel('Nomor dokumen BA',{exact:true}).count(),0);
  assert.equal(await page.getByLabel('Lokasi pekerjaan',{exact:true}).count(),0);
  console.log(kind+' editor and publish confirmation verified');
 }
 await selectors.nth(1).selectOption('pekerjaan');
 const editor=page.getByRole('region',{name:'Isi dokumen',exact:true});
 const capacityFields={
  'Nama proyek':'Uji kapasitas BAST','Tanggal dokumen':'30/11/2026','Periode dokumen':'November 2026',
  'Periode pelaksanaan pekerjaan':'November 2026','Perusahaan penyedia':'PT Penyedia Sintetis',
  'Uraian pekerjaan 1':'Pekerjaan sintetis untuk pengujian ekspor PDF','Periode/Hasil 1':'Selesai November 2026',
  'Perusahaan Pihak Pertama':'PT Pelanggan Sintetis','Penanda tangan Pihak Pertama':'Penguji Pelanggan',
  'Jabatan Pihak Pertama':'Manajer Pengujian','Nama penanda tangan':'Penguji Penyedia','Jabatan penanda tangan':'Manajer Proyek',
 };
 for(const [label,value] of Object.entries(capacityFields))await editor.getByRole('textbox',{name:label,exact:true}).fill(value);
 assert.equal(await page.getByRole('button',{name:'Terbitkan Dokumen',exact:true}).isDisabled(),true);
 await editor.getByRole('checkbox',{name:/Saya mengonfirmasi isi/}).check();
 await page.waitForFunction(()=>Array.from(document.querySelectorAll('.document-page-source .ba-managed-detail tbody td')).some(cell=>cell.textContent?.trim()==='Selesai November 2026'));
 assert.equal(await page.getByRole('button',{name:'Terbitkan Dokumen',exact:true}).isEnabled(),true);
 console.log('Capacity fixture field selection, detail preview and confirmation verified.');
 await page.setViewportSize({width:400,height:800});await page.getByRole('button',{name:'Pratinjau',exact:true}).click();await page.locator('.document-preview').waitFor({state:'visible'});
 console.log('Managed Service mobile preview verified.');
}finally{await browser?.close();await server.close();}
