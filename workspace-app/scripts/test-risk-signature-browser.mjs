// Actual browser PDF renderer and HTML clone for risk signature, using synthetic issued records only.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {createServer} from 'vite';
const require=createRequire(new URL('../../self-hosted/package.json',import.meta.url));
const {chromium}=require('playwright');
const fixture='/@fs/'+resolve('scripts/fixtures/risk-signature-batch11.tsx').replaceAll('\\','/');
const server=await createServer({mode:'self-hosted',server:{host:'127.0.0.1',port:0,strictPort:true},plugins:[{name:'risk-signature-test',configureServer(server){server.middlewares.use('/__risk-signature-test',async(req,res)=>{res.setHeader('Content-Type','text/html');res.end(await server.transformIndexHtml('/__risk-signature-test','<!doctype html><html><body><div id="root"></div><script type="module" src="'+fixture+'"></script></body></html>'));});}}]});
let browser;
try{
  await server.listen();
  const origin='http://127.0.0.1:'+server.httpServer.address().port;
  browser=await chromium.launch({headless:true});
  const page=await browser.newPage({viewport:{width:1440,height:950}});
  await page.route('**/api/**',route=>route.abort());
  const errors=[];page.on('pageerror',error=>errors.push(error.message));
  await page.addInitScript(()=>{
    window.__signatureMeasurement=null;
    new MutationObserver(()=>{
      const paper=document.querySelector('.document-export-surface > .paper');
      const block=paper?.querySelector('.assignment-signature');
      if(!block?.textContent?.includes('QA Historical Signer'))return;
      const space=block.querySelector('.paper-signature-space');
      const name=block.querySelector('.signature-space > p > strong');
      const date=block.querySelector(':scope > p:first-child');
      const title=Array.from(block.querySelectorAll(':scope > p')).find(p=>p.textContent==='QA Historical Role');
      if(!space||!name||!date||!title)return;
      window.__signatureMeasurement={
        text:block.textContent,date:date.textContent,title:title.textContent,spacing:parseFloat(getComputedStyle(block.querySelector('.signature-space')).marginTop),
        blockSpacing:parseFloat(getComputedStyle(block).marginTop),height:space.getBoundingClientRect().height,
        gap:space.getBoundingClientRect().top-date.getBoundingClientRect().bottom,
        bold:Number(getComputedStyle(name).fontWeight),tables:block.querySelectorAll('table').length,headings:block.querySelectorAll('h3').length,
        image:space.querySelectorAll('img').length,department:block.textContent.includes('QA Historical Department')
      };
    }).observe(document,{subtree:true,childList:true});
  });
  async function render(kind,image){
    await page.goto(origin+'/__risk-signature-test?kind='+kind+'&image='+image);
    await page.getByRole('button',{name:/Arsip dokumen/}).click();
    await page.getByRole('button',{name:/QA Project/}).last().click();
    await page.waitForFunction(()=>window.__signatureMeasurement!==null,{timeout:30000});
    await page.waitForFunction(()=>document.querySelector('.document-pagination')?.getAttribute('aria-busy')==='false');
    await page.locator('[data-preview-page="1"] canvas').waitFor({state:'visible'});
    const metrics=await page.evaluate(()=>window.__signatureMeasurement);
    assert.ok(metrics.date.includes('QA Place')&&metrics.date.includes('2027'));
    assert.equal(metrics.title,'QA Historical Role');
    assert.equal(metrics.bold,700);
    assert.equal(metrics.tables,0);assert.equal(metrics.headings,0);
    assert.equal(metrics.image,image==='yes'?1:0);
    assert.ok(Math.abs(metrics.height-24*96/25.4)<2,'24mm signature area');
    return metrics;
  }
  for(const image of ['no','yes']){
    const pm=await render('assignment',image),risk=await render('risk',image);
    for(const key of ['spacing','blockSpacing','height','gap'])assert.ok(Math.abs(pm[key]-risk[key])<2,'PM/risk signature layout '+key);
    assert.ok(!risk.text.includes('Penyusun')&&!risk.text.includes('QA logged-in user'));
    console.log('PASS actual PDF/HTML risk signature parity, image='+image);
  }
  assert.deepEqual(errors,[]);
}finally{await browser?.close();await server.close();}
