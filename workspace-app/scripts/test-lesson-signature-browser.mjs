// Real HTML-to-PDF preview renderer alignment check with synthetic lesson signatures only.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {createServer} from 'vite';
const require=createRequire(new URL('../../self-hosted/package.json',import.meta.url));
const {chromium}=require('playwright');
const fixture='/@fs/'+resolve('scripts/fixtures/lesson-signature-batch12.tsx').replaceAll('\\','/');
const server=await createServer({mode:'self-hosted',cacheDir:'node_modules/.vite-ll-signature',server:{host:'127.0.0.1',port:0,strictPort:true},plugins:[{name:'ll-signature-test',configureServer(server){server.middlewares.use('/__ll-signature-test',async(req,res)=>{res.setHeader('Content-Type','text/html');res.end(await server.transformIndexHtml('/__ll-signature-test','<!doctype html><html><body><div id="root"></div><script type="module" src="'+fixture+'"></script></body></html>'));});}}]});
let browser;
try{
  await server.listen();const origin='http://127.0.0.1:'+server.httpServer.address().port;
  browser=await chromium.launch({headless:true});
  const page=await browser.newPage({viewport:{width:1440,height:950}});
  await page.route('**/api/**',route=>route.abort());
  const errors=[];page.on('pageerror',error=>errors.push(error.message));
  await page.addInitScript(()=>{
    window.__llSignature=null;
    new MutationObserver(()=>{
      const paper=document.querySelector('.document-export-surface > .lesson-paper');
      const block=paper?.querySelector('.signature-preview');
      if(!block)return;
      const section=block.parentElement;
      const rect=section.getBoundingClientRect();
      if(!block.classList.contains('lesson-manager-only')){
        window.__llSignature={legacy:true,children:block.children.length,cols:getComputedStyle(block).gridTemplateColumns,names:block.textContent};
        return;
      }
      const signature=block.querySelector('.lesson-manager-signature');
      const date=signature.querySelector(':scope > p:first-child');
      const slot=signature.querySelector('.paper-signature-space');
      const name=signature.querySelector('.signature-space > p > strong');
      const title=signature.querySelector(':scope > p:last-child');
      const elements=[block,signature,date,slot,name,title,...slot.querySelectorAll('img')];
      const offsets=elements.map(el=>{const box=el.getBoundingClientRect();return {left:box.left-rect.left,right:rect.right-box.right,top:box.top,bottom:box.bottom,textAlign:getComputedStyle(el).textAlign};});
      window.__llSignature={legacy:false,children:block.children.length,text:signature.textContent,date:date.textContent,title:title.textContent,bold:Number(getComputedStyle(name).fontWeight),
        offsets,height:slot.getBoundingClientRect().height,images:slot.querySelectorAll('img').length,sectionBottom:rect.bottom,slotWidth:slot.clientWidth,slotScrollWidth:slot.scrollWidth};
    }).observe(document,{subtree:true,childList:true});
  });
  for(const mode of [{image:'no',legacy:'no'},{image:'yes',legacy:'no'},{image:'yes',legacy:'yes'}]){
    await page.goto(origin+'/__ll-signature-test?image='+mode.image+'&legacy='+mode.legacy);
    await page.waitForFunction(()=>Boolean(window.__llSignature));
    const m=await page.evaluate(()=>window.__llSignature);
    if(mode.legacy==='yes'){
      assert.equal(m.children,2);assert.ok(m.names.includes('QA Writer')&&m.names.includes('QA Historical Manager'));
      assert.equal(m.cols.split(' ').length,2);
    }else{
      assert.equal(m.children,1);assert.ok(m.date.includes('QA Place')&&m.date.includes('2027'));
      assert.equal(m.title,'Project Manager');assert.ok(m.text.includes('QA Historical Manager'));
      assert.equal(m.bold,700);assert.equal(m.images,mode.image==='yes'?1:0);
      assert.ok(Math.abs(m.height-24*96/25.4)<2,'24mm signature area');
      for(const el of m.offsets){assert.ok(Math.abs(el.left)<2,'all elements flush left');assert.ok(el.right>=-1,'no horizontal clipping');assert.ok(el.bottom<=m.sectionBottom+1,'no vertical clipping');assert.equal(el.textAlign,'left');}
      assert.ok(m.slotScrollWidth<=m.slotWidth+1);
      const [, ,date,slot,name,title]=m.offsets;assert.ok(date.bottom<=slot.top&&slot.bottom<=name.top&&name.bottom<=title.top);
    }
    await page.locator('[data-preview-page="1"] canvas').waitFor({state:'visible'});
    assert.equal(await page.locator('[data-preview-page]').count(),2,'two actual PDF pages, no overflow clipping');
    await page.getByRole('button',{name:'Halaman berikutnya',exact:true}).click();
    await page.locator('[data-preview-page="2"] canvas').waitFor({state:'visible'});
    await page.waitForFunction(()=>document.querySelector('[data-preview-page="2"] canvas')?.width>0);
    console.log('PASS actual Lesson Learned PDF/HTML signature, image='+mode.image+', legacy='+mode.legacy);
  }
  assert.deepEqual(errors,[]);
}finally{await browser?.close();await server.close();}
