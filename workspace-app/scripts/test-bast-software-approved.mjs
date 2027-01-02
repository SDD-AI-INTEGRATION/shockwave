import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {mkdir} from 'node:fs/promises';
import {createServer} from 'vite';
const require=createRequire(import.meta.url);
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const fixtures={paper:'/@fs/'+resolve('scripts/fixtures/bast-software-approved.tsx').replaceAll('\\','/'),editor:'/@fs/'+resolve('scripts/fixtures/lesson-manager-form.tsx').replaceAll('\\','/')};
const server=await createServer({mode:'self-hosted',cacheDir:'node_modules/.vite-bast-software',server:{host:'127.0.0.1',port:0,strictPort:true},plugins:[{name:'ba-software-fixture',configureServer(server){for(const name of Object.keys(fixtures))server.middlewares.use('/__ba-'+name,async(req,res)=>{res.setHeader('Content-Type','text/html');res.end(await server.transformIndexHtml('/__ba-'+name,'<!doctype html><html><body><div id="root"></div><script type="module" src="'+fixtures[name]+'"></script></body></html>'));});}}]});
let browser;
try{
 await server.listen();
 const origin='http://127.0.0.1:'+server.httpServer.address().port;
 browser=await chromium.launch({headless:true});const page=await browser.newPage({viewport:{width:1440,height:950}});
 await page.route('**/api/**',route=>route.request().method()==='GET'?route.fulfill({json:[]}):route.abort());
 const kinds=['fsdtsd','sit','uat','golive','pir','trainingSoftware'];
 for(const kind of kinds){
  await page.goto(origin+'/__ba-paper?kind='+kind);
  const source=page.locator('.document-page-source .ba-reviewed');
  await source.waitFor({state:'attached'});
  assert.equal(await source.getAttribute('data-software-layout'),'reviewed-v1');
  assert.equal(await page.locator('.document-page-source article').getAttribute('data-page-margin'),'25.4');
  await page.locator('[data-preview-page="1"] canvas').waitFor({state:'visible'});
  assert.equal(await page.locator('[data-preview-page]').count(),1,kind+' representative fixture should fit one page');
  const box=await page.locator('[data-preview-page="1"]').boundingBox();assert.ok(Math.abs(box.width/box.height-210/297)<.012);
  const layout=await source.locator('.ba-reviewed-header td').first().evaluate(el=>{const s=getComputedStyle(el);return {top:parseFloat(s.paddingTop),left:parseFloat(s.paddingLeft)}});assert.ok(layout.top>=6&&layout.left>=7);
  assert.equal(await source.locator('.ba-reviewed-signatures td').count(),2);
  assert.ok((await source.innerText()).includes('Portal Aplikasi Contoh')||(await source.innerText()).includes('PORTAL APLIKASI CONTOH'));
  assert.equal(await source.locator('mark').count(),0);
  if(process.env.BA_PREVIEW_SCREENSHOTS){await mkdir(process.env.BA_PREVIEW_SCREENSHOTS,{recursive:true});await page.locator('[data-preview-page="1"] canvas').screenshot({path:resolve(process.env.BA_PREVIEW_SCREENSHOTS,kind+'.png')});}
  const word=await page.evaluate(()=>window.reviewedWordXml());
  assert.ok(word.includes('w:top="1440"')&&word.includes('w:bottom="1440"')&&word.includes('w:left="1440"')&&word.includes('w:right="1440"'));
  assert.ok(word.includes('w:w="11906"')&&word.includes('w:h="16838"'));
  const wordText=await page.evaluate(xml=>{
    const doc=new DOMParser().parseFromString(xml,'application/xml');
    if(doc.getElementsByTagName('parsererror').length)throw new Error('Invalid Word XML');
    return Array.from(doc.getElementsByTagNameNS('http://schemas.openxmlformats.org/wordprocessingml/2006/main','t'),node=>node.textContent??'').join('');
  },word);
  assert.ok(wordText.includes('PORTAL APLIKASI CONTOH')&&wordText.includes('PIHAK PERTAMA')&&wordText.includes('PIHAK KEDUA'));
  assert.ok(!word.includes('w:highlight'));
  assert.ok(word.includes('w:ascii="Arial"'));
  console.log(kind+' one-page A4, header padding, signer layout passed');
 }
 await page.goto(origin+'/__ba-paper?kind=sit&long=1');
 await page.locator('[data-preview-page="1"] canvas').waitFor({state:'visible'});
 assert.ok(await page.locator('[data-preview-page]').count()>1,'long SIT should paginate, not clip');
 const longSource=page.locator('.document-page-source .ba-reviewed');
 assert.equal(await longSource.locator('.ba-reviewed-list li').count(),35);
 assert.ok((await longSource.innerText()).includes('Kegiatan SIT 35:'));
 const longWord=await page.evaluate(()=>window.reviewedWordXml());
 assert.ok(longWord.includes('Kegiatan SIT 35:'));
 console.log('Long SIT preserves all 35 activities and naturally paginates.');
 await page.goto(origin+'/__ba-editor?kind=bast');
 const selectors=page.locator('.bast-template-selectors select');
 await selectors.nth(0).selectOption('Software');
 for(const kind of kinds){
  await selectors.nth(1).selectOption(kind);
  await page.locator('.document-page-source .ba-reviewed').waitFor({state:'attached'});
  assert.equal(await page.getByText('Konfirmasi isi',{exact:true}).count(),1);
  assert.equal(await page.getByRole('button',{name:'Terbitkan Dokumen',exact:true}).isDisabled(),true);
  assert.equal(await page.getByLabel('Nomor ST',{exact:true}).count(),1);
  console.log(kind+' editor, new reviewed layout, confirmation gate passed');
 }
 await page.setViewportSize({width:400,height:800});await page.getByRole('button',{name:'Pratinjau',exact:true}).click();
 await page.locator('.document-preview').waitFor({state:'visible'});
 console.log('Mobile BAST Software preview passed.');
}finally{await browser?.close();await server.close();}
