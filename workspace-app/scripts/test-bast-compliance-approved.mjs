import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {mkdir} from 'node:fs/promises';
import {createServer} from 'vite';
const require=createRequire(import.meta.url),{chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const fixtures={paper:'/@fs/'+resolve('scripts/fixtures/bast-compliance-approved.tsx').replaceAll('\\','/'),editor:'/@fs/'+resolve('scripts/fixtures/lesson-manager-form.tsx').replaceAll('\\','/')};
const server=await createServer({mode:'self-hosted',cacheDir:'node_modules/.vite-bast-compliance',server:{host:'127.0.0.1',port:0,strictPort:true},plugins:[{name:'ba-compliance-fixture',configureServer(server){for(const name of Object.keys(fixtures))server.middlewares.use('/__ba-'+name,async(req,res)=>{res.setHeader('Content-Type','text/html');res.end(await server.transformIndexHtml('/__ba-'+name,'<!doctype html><html><body><div id="root"></div><script type="module" src="'+fixtures[name]+'"></script></body></html>'));});}}]});
let browser;
try{
 await server.listen();const origin='http://127.0.0.1:'+server.httpServer.address().port;
 browser=await chromium.launch({headless:true});const page=await browser.newPage({viewport:{width:1440,height:950}});
 await page.route('**/api/**',route=>route.request().method()==='GET'?route.fulfill({json:route.request().url().includes('/auth/document-identity')?{companyName:'PT Identitas QA',companyAddress:'Alamat Master QA'}:[]}):route.abort());
 const kinds=['verifikasi','capaianTkdn','monitoring','monitoringTkdn'];
 for(const kind of kinds){
  await page.goto(origin+'/__ba-paper?kind='+kind);const src=page.locator('.document-page-source .ba-compliance-reviewed');await src.waitFor({state:'attached'});
  assert.deepEqual(await page.evaluate(()=>window.complianceIssues()),[]);
  assert.equal(await src.getAttribute('data-compliance-layout'),'reviewed-v1');await page.locator('[data-preview-page="1"] canvas').waitFor({state:'visible'});
  assert.equal(await page.locator('[data-preview-page]').count(),1,kind+' single page');assert.equal(await page.locator('.document-page-source article').getAttribute('data-page-margin'),'25.4');
  assert.ok((await src.locator('.ba-reviewed-project').innerText()).includes('Kantor Pelanggan Contoh'));
  assert.equal(await src.locator('.ba-reviewed-signatures td').count(),1);assert.ok((await src.locator('.ba-reviewed-signatures').innerText()).includes('Nina QA'));
  assert.equal(await src.locator('.ba-reviewed-signatures td').evaluate(el=>getComputedStyle(el).textAlign),'left');
  assert.equal(await src.locator('mark').count(),0);
  const expected=kind==='verifikasi'?['Desember 2026','70%','45%']:kind==='capaianTkdn'?['lebih tinggi sebesar 25%']:['70%','35%'];
  const text=await src.innerText();for(const s of expected)assert.ok(text.includes(s),s);
  if(process.env.BA_PREVIEW_SCREENSHOTS){await mkdir(process.env.BA_PREVIEW_SCREENSHOTS,{recursive:true});await page.locator('[data-preview-page="1"] canvas').screenshot({path:resolve(process.env.BA_PREVIEW_SCREENSHOTS,kind+'.png')});}
  const xml=await page.evaluate(()=>window.complianceWord()),plain=xml.replace(/<[^>]+>/g,'');assert.ok(xml.includes('w:top="1440"')&&xml.includes('w:left="1440"')&&xml.includes('w:w="11906"')&&xml.includes('w:h="16838"')&&xml.includes('w:ascii="Arial"'));assert.ok(!xml.includes('w:highlight'));assert.ok(plain.includes('Kantor Pelanggan Contoh')&&plain.includes('Nina QA')&&plain.includes('Alamat Penyedia Contoh'));for(const s of expected)assert.ok(plain.includes(s),s);
  console.log(kind+' A4, content, left signer and editable Word verified');
 }
 await page.goto(origin+'/__ba-editor?kind=bast');const selectors=page.locator('.bast-template-selectors select');
 assert.equal(await selectors.nth(1).locator('option[value="bast1"]').innerText(),'BAST');assert.equal(await selectors.nth(1).locator('option[value="bast2"]').count(),0);
 await selectors.nth(0).selectOption('Lain-lain');
 for(const kind of kinds){await selectors.nth(1).selectOption(kind);await page.locator('.document-page-source .ba-compliance-reviewed').waitFor({state:'attached'});assert.equal(await page.getByText('Konfirmasi isi',{exact:true}).count(),1);assert.equal(await page.getByRole('button',{name:'Terbitkan Dokumen',exact:true}).isDisabled(),true);assert.equal(await page.getByRole('textbox',{name:'Lokasi pekerjaan',exact:true}).count(),1);assert.equal(await page.getByRole('textbox',{name:'Nama proyek',exact:true}).count(),1);assert.equal(await page.getByRole('textbox',{name:'Perusahaan penyedia',exact:true}).inputValue(),'PT Identitas QA');assert.equal(await page.getByRole('textbox',{name:'Alamat penyedia',exact:true}).inputValue(),'Alamat Master QA');console.log(kind+' editor, master identity and publication confirmation verified');}
 await page.setViewportSize({width:400,height:800});await page.getByRole('button',{name:'Pratinjau',exact:true}).click();await page.locator('.document-preview').waitFor({state:'visible'}); console.log('Mobile and retired Infrastructure option verified');
 await page.setViewportSize({width:1440,height:950});
 await page.route('**/api/v1/documents/bast',route=>route.fulfill({json:[{id:'00000000-0000-4000-8000-000000000001',version:1,updated:'2026-12-31T01:00:00Z',data:{kind:'bast2',projectId:'',fields:{work:'QA Arsip BAST 2',provider:'Penyedia QA'},billing:[],published:true}}]}));
 await page.goto(origin+'/__ba-editor?kind=bast');await page.getByRole('button',{name:'Arsip dokumen',exact:true}).click();await page.getByRole('button',{name:/^QA Arsip BAST 2/}).click();assert.equal(await page.locator('.bast-template-selectors select').nth(1).inputValue(),'bast2');assert.equal(await page.getByRole('region',{name:'Isi dokumen',exact:true}).count(),0);await page.getByRole('button',{name:'BAST Baru',exact:true}).click();assert.equal(await page.locator('.bast-template-selectors select').nth(1).inputValue(),'bast1');assert.equal(await page.locator('.bast-template-selectors select').nth(1).locator('option[value="bast2"]').count(),0);console.log('Legacy BAST 2 archive remains readable; new creation returns to BAST.');
}finally{await browser?.close();await server.close();}
