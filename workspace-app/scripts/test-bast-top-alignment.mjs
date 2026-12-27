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
 const cases=[['Managed Service','pekerjaan'],['Infrastructure','ceklis'],['Berita Acara Khusus','fsd']];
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
 for(const width of [1440,900]){
   await page.setViewportSize({width,height:900});
   await page.goto(origin+'/__bast-test?kind=bast');
   for(const [category,kind] of cases){
     await mode(category,kind);const measured=await alignment();console.log(width+' '+kind,measured);
     assert.equal(measured.compact,'false');
     assert.ok(Math.abs(measured.first-measured.preview)<=2,kind+' first card offset: '+JSON.stringify(measured));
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
