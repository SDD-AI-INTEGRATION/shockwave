import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {createServer} from 'vite';
const require=createRequire(import.meta.url);
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const fixture='/@fs/'+resolve('scripts/fixtures/lesson-manager-form.tsx').replaceAll('\\','/');
const server=await createServer({mode:'self-hosted',cacheDir:'node_modules/.vite-bast-alignment',server:{host:'127.0.0.1',port:0,strictPort:true},plugins:[{name:'bast-alignment-fixture',configureServer(server){server.middlewares.use('/__bast-test',async(req,res)=>{res.setHeader('Content-Type','text/html');res.end(await server.transformIndexHtml('/__bast-test','<!doctype html><html><body><div id="root"></div><script type="module" src="'+fixture+'"></script></body></html>'));});}}]});
let browser;
try{
 await server.listen(); const origin='http://127.0.0.1:'+server.httpServer.address().port;
 browser=await chromium.launch({headless:true});
 const page=await browser.newPage({viewport:{width:1440,height:900}});
 await page.route('**/api/**',route=>route.request().method()==='GET'?route.fulfill({json:[]}):route.abort());
 const cases=[['Managed Service','pekerjaan'],['Infrastructure','ceklis'],['Software','fsdtsd']];
 async function mode(category,kind){
   const selectors=page.locator('.bast-template-selectors select');
   await selectors.nth(0).selectOption(category);await selectors.nth(1).selectOption(kind);
   await page.locator('.bast-editor .document-field-card').first().waitFor();
   await page.locator('.document-workspace').waitFor();
   await page.evaluate(()=>window.scrollTo(0,0));
 }
 async function alignment(){
   return page.locator('.document-workspace').evaluate(workspace=>{
     const editor=workspace.querySelector('.bast-editor');
     const fieldset=editor.querySelector(':scope > fieldset');
     const first=editor.querySelector('.document-field-card');
     const preview=workspace.querySelector('.document-preview');
     return {compact:workspace.dataset.compact,first:first.getBoundingClientRect().top,preview:preview.getBoundingClientRect().top,
       fieldsetMargin:fieldset?getComputedStyle(fieldset).marginTop:null,
       editor:editor.getBoundingClientRect().top,
       heading:first.querySelector('h3')?.textContent};
   });
 }
 async function paperLayout(kind,isSpecial=kind==='fsd'){
   const standard=page.locator('.document-page-source article.bast-paper');
   const special=page.locator('.document-page-source .ba-docx-wrapper > section.ba-docx').first();
   if(isSpecial){
     await special.waitFor({state:'attached'});
     const dimensions=await special.evaluate(el=>{
       const css=getComputedStyle(el),box=el.getBoundingClientRect();
       return {width:box.width,height:parseFloat(css.minHeight),margin:[css.paddingTop,css.paddingRight,css.paddingBottom,css.paddingLeft].map(parseFloat)};
     });
     assert.ok(Math.abs(dimensions.width-210*96/25.4)<2,JSON.stringify(dimensions));
     assert.ok(Math.abs(dimensions.height-297*96/25.4)<2,JSON.stringify(dimensions));
     assert.ok(dimensions.margin.every(value=>Math.abs(value-96)<1),JSON.stringify(dimensions));
   }else{
     await standard.waitFor({state:'attached'});
     assert.equal(await standard.getAttribute('data-page-orientation'),'portrait');
     assert.equal(await standard.getAttribute('data-page-margin'),'25.4');
   }
   const sheet=page.locator('[data-preview-page="1"]');
   await sheet.locator('canvas').waitFor({state:'visible'});
   const box=await sheet.boundingBox();
   assert.ok(Math.abs(box.width/box.height-210/297)<.012,kind+' preview is not A4 portrait');
 }
 for(const width of [1440,900]){
   await page.setViewportSize({width,height:900});
   await page.goto(origin+'/__bast-test?kind=bast');
   for(const [category,kind] of cases){
     await mode(category,kind);const measured=await alignment();await paperLayout(kind);console.log(width+' '+kind,measured);
     assert.equal(measured.compact,'false');
     assert.ok(Math.abs(measured.first-measured.preview)<=2,kind+' first card offset: '+JSON.stringify(measured));
   }
 }
 // Special category and its in-memory template route have been retired from BAST.
 const categories=page.locator('.bast-template-selectors select').nth(0).locator('option');
 assert.deepEqual(await categories.evaluateAll(items=>items.map(option=>option.value)),['Infrastructure','Software','Managed Service','Lain-lain']);

 // Check every active BAST type, including supplementary/checklist tables and Word's independent shading.
 const selectors=page.locator('.bast-template-selectors select');
 for(const category of ['Infrastructure','Software','Managed Service','Lain-lain']){
   await selectors.nth(0).selectOption(category);
   const kinds=await selectors.nth(1).locator('option').evaluateAll(items=>items.map(option=>option.value));
   for(const kind of kinds){
     await mode(category,kind);
     const cells=page.locator('.document-page-source article.bast-paper :is(table,thead,tbody,tfoot,tr,th,td)');
     await cells.first().waitFor({state:'attached'});
     const fills=await cells.evaluateAll(items=>items.map(el=>getComputedStyle(el).backgroundColor));
     assert.ok(fills.every(fill=>fill==='rgb(255, 255, 255)'),category+' '+kind+' unexpected fill: '+[...new Set(fills)].join(','));
     const xml=await page.evaluate(()=>window.bastWordXml());
     const fillsWord=[...xml.matchAll(/<w:shd\b[^>]*w:fill="([^"]+)"/g)].map(match=>match[1]);
     assert.ok(xml.includes('<w:tbl>'),kind+' should export tables');
     assert.ok(fillsWord.every(fill=>/^(FFFFFF|auto)$/i.test(fill)),kind+' Word fill: '+fillsWord.join(','));
     console.log(category+' '+kind+' white table preview and Word verified');
   }
 }
 await page.setViewportSize({width:400,height:800});await page.goto(origin+'/__bast-test?kind=bast');
 await page.locator('.bast-editor .document-field-card').first().waitFor();
 assert.equal(await page.locator('.document-workspace').getAttribute('data-compact'),'true');
 await page.getByRole('button',{name:'Pratinjau',exact:true}).click();
 await page.locator('.document-preview').waitFor({state:'visible'});
 await page.getByRole('button',{name:'Editor',exact:true}).click();
 await page.locator('.bast-editor .document-field-card').first().waitFor({state:'visible'});
 console.log('Compact BAST editor/preview modes passed.');
}finally{await browser?.close();await server.close();}
