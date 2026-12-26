// Synthetic real shared preview renderer: no API calls or production data.
// Run from workspace-app with PLAYWRIGHT_MODULE pointing to an installed package.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {createServer} from 'vite';
const require=createRequire(import.meta.url);
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const fixture='/@fs/'+resolve('scripts/fixtures/document-typography.tsx').replaceAll('\\','/');
const server=await createServer({mode:'self-hosted',server:{host:'127.0.0.1',port:0,strictPort:true},plugins:[{name:'typography-test-page',configureServer(server){server.middlewares.use('/__typography-test',async(req,res)=>{res.setHeader('Content-Type','text/html');res.end(await server.transformIndexHtml('/__typography-test','<!doctype html><html><body><div id="root"></div><script type="module" src="'+fixture+'"></script></body></html>'));});}}]});
let browser;
try{
  await server.listen();
  const origin='http://127.0.0.1:'+server.httpServer.address().port;
  browser=await chromium.launch({headless:true});
  const page=await browser.newPage({viewport:{width:1440,height:950}});
  await page.route('**/api/**',route=>route.abort());
  const errors=[];page.on('pageerror',error=>errors.push(error.message));
  await page.addInitScript(()=>{
    window.__cloneTypography=null;
    new MutationObserver(()=>{
      const paper=document.querySelector('.document-export-surface > .paper');
      if(!paper)return;
      const computed=el=>{const s=getComputedStyle(el);return {size:parseFloat(s.fontSize),family:s.fontFamily,bold:Number(s.fontWeight)}};
      window.__cloneLayout={
        slots:[...paper.querySelectorAll('.paper-signature-space')].map(el=>el.getBoundingClientRect().height),
        heading:paper.querySelector('.document-letterhead h2')?getComputedStyle(paper.querySelector('.document-letterhead h2')).textAlign:null,
        divider:paper.querySelector('.document-letterhead')?parseFloat(getComputedStyle(paper.querySelector('.document-letterhead')).borderBottomWidth):0,
        checklist:[...paper.querySelectorAll('.lesson-paper-checklist thead tr:first-child th')].map(el=>({whiteSpace:getComputedStyle(el).whiteSpace,width:el.getBoundingClientRect().width,scrollWidth:el.scrollWidth,clientWidth:el.clientWidth})),
        risks:[...paper.querySelectorAll('.risk-register-paper-table th,.risk-register-paper-table td')].map(el=>({width:el.clientWidth,scrollWidth:el.scrollWidth})),
        colors:[...paper.querySelectorAll('.paper-classification')].map(el=>getComputedStyle(el).backgroundColor)
      };
      window.__cloneTypography={paper:computed(paper),...Object.fromEntries([...paper.querySelectorAll('[data-test]')].map(el=>[el.dataset.test,computed(el)]))};
    }).observe(document,{childList:true,subtree:true});
  });
  const near=(actual,pt,context)=>assert.ok(Math.abs(actual-pt*4/3)<.08,context+': '+actual+'px instead of '+pt+'pt');
  for(const kind of ['assignment','risk','mom','bast','lesson','weekly','meeting','saved','fixed-ba']){
    await page.goto(origin+'/__typography-test?kind='+kind);
    const article=page.locator('.document-page-source > article.paper');await article.waitFor({state:'attached'});
    const sizes=await article.evaluate(paper=>{
      const computed=el=>{const s=getComputedStyle(el);return {size:parseFloat(s.fontSize),family:s.fontFamily,bold:Number(s.fontWeight)}};
      return {paper:computed(paper),...Object.fromEntries([...paper.querySelectorAll('[data-test]')].map(el=>[el.dataset.test,computed(el)]))};
    });
    if(kind==='fixed-ba'){
      near(sizes.paper.size,9,'Fixed BA body is unchanged');near(sizes.title.size,12,'Fixed BA title is unchanged');
    }else{
      const bodyPt=kind==='saved'?13:11;
      for(const field of ['paper','number','body','list','table-header','table-body'])near(sizes[field].size,bodyPt,kind+' '+field);
      for(const heading of ['subheading','subheading4',...(kind==='lesson'?['category']:[])]){
        near(sizes[heading].size,12,kind+' '+heading);assert.equal(sizes[heading].bold,700);
      }
      near(sizes.title.size,14,kind+' title');assert.equal(sizes.title.bold,700);
      const font=kind==='saved'?'Georgia':'Arial';
      for(const field of ['paper','body','title','subheading','table-body'])assert.match(sizes[field].family,new RegExp(font,'i'));
    }
    // The clone is the actual HTML-to-PDF pipeline used by shared DocumentPreview.
    await page.waitForFunction(()=>Boolean(window.__cloneTypography));
    const clone=await page.evaluate(()=>window.__cloneTypography);
    near(clone.paper.size,kind==='fixed-ba'?9:kind==='saved'?13:11,kind+' cloned body');
    near(clone.title.size,kind==='fixed-ba'?12:14,kind+' cloned title');
    if(kind!=='fixed-ba')near(clone['table-body'].size,kind==='saved'?13:11,kind+' cloned cell');
    await page.getByRole('region',{name:'Pratinjau dokumen',exact:true}).locator('[data-preview-page="1"] canvas').waitFor({state:'visible'});
    console.log(kind+' typography + shared PDF preview passed');
  }
  // Fit the first portrait or landscape sheet in the actual viewport at default zoom.
  async function fit(){
    await page.locator('[data-preview-page="1"] canvas').waitFor({state:'visible'});
    await page.waitForFunction(()=>{
      const sheet=document.querySelector('[data-preview-page="1"]');
      const scroll=document.querySelector('.document-sheet-scroll');
      if(!sheet||!scroll)return false;
      const s=sheet.getBoundingClientRect(),v=scroll.getBoundingClientRect();
      return s.width>0&&s.height>0&&s.left>=v.left&&s.right<=v.right+1&&s.top>=v.top&&s.bottom<=v.bottom+1;
    });
  }
  for(const [width,height] of [[1440,950],[900,650],[400,780]]){
    await page.setViewportSize({width,height});
    for(const kind of ['assignment','weekly']){
      await page.goto(origin+'/__typography-test?kind='+kind);
      await fit();
      console.log(kind+' fit at '+width+'x'+height+' passed');
    }
  }
  await page.setViewportSize({width:1100,height:750});
  for(const kind of ['layout-lesson','layout-mom','layout-risk','layout-assignment']){
    await page.goto(origin+'/__typography-test?kind='+kind);
    await fit();
    const layout=await page.evaluate(()=>window.__cloneLayout);
    assert.ok(layout.slots.length>0,kind+' has signature space');
    for(const height of layout.slots)assert.ok(Math.abs(height-24*96/25.4)<1,kind+' fixed slot height '+height);
    assert.ok(layout.divider>0,kind+' document divider exists');
    if(kind==='layout-lesson'){
      assert.equal(layout.heading,'left');
      assert.equal(layout.checklist[0].whiteSpace,'nowrap');
      assert.ok(layout.checklist[0].scrollWidth<=layout.checklist[0].clientWidth+1);
      const second=page.getByRole('button',{name:'Halaman berikutnya'});
      await second.click();
      await page.waitForFunction(()=>document.querySelector('.document-page-navigation span')?.textContent?.includes('Halaman 2 /'));
      await page.getByRole('button',{name:'Halaman sebelumnya'}).click();
      await page.waitForFunction(()=>document.querySelector('.document-page-navigation span')?.textContent?.includes('Halaman 1 /'));
      const initial=await page.locator('[data-preview-page="1"]').evaluate(el=>el.getBoundingClientRect().width);
      await page.getByRole('slider',{name:'Zoom pratinjau dokumen'}).focus();
      await page.keyboard.press('End');
      await page.waitForFunction(initial=>document.querySelector('[data-preview-page="1"]').getBoundingClientRect().width>initial*1.8,initial);
    }
    if(kind==='layout-mom')assert.ok(!(await page.locator('.document-page-source .document-letterhead').innerText()).includes('DO NOT SHOW COMPANY'));
    if(kind==='layout-risk')for(const cell of layout.risks)assert.ok(cell.scrollWidth<=cell.width+1,'risk cell clips '+JSON.stringify(cell));
    if(kind==='layout-assignment')assert.deepEqual(layout.colors,['rgb(220, 241, 232)','rgb(255, 240, 207)','rgb(251, 226, 228)']);
    console.log(kind+' layout passed');
  }
  // Real long editor and sticky preview: scrolling either side must not
  // change the physical displayed A4 dimensions. Resize/explicit zoom may.
  await page.setViewportSize({width:1440,height:950});
  await page.goto(origin+'/__typography-test?kind=scroll');
  await fit();
  const geometry=()=>page.locator('[data-preview-page="1"]').evaluate(sheet=>{
    const stage=sheet.closest('.document-preview'),scroll=stage.querySelector('.document-sheet-scroll');
    const rect=sheet.getBoundingClientRect(),panel=stage.getBoundingClientRect();
    return {width:rect.width,height:rect.height,scrollHeight:scroll.clientHeight,stageBottom:panel.bottom,stageTop:panel.top,zoom:Number(stage.querySelector('input[type=range]').value),documentScroll:window.scrollY};
  });
  const original=await geometry();
  assert.ok(original.stageBottom<=951,'Initial preview stage fits visible viewport: '+JSON.stringify(original));
  const unchanged=async(label)=>{
    await page.waitForTimeout(300);
    const actual=await geometry();
    for(const key of ['width','height','scrollHeight','zoom'])assert.ok(Math.abs(actual[key]-original[key])<1,label+' changed '+key+': '+JSON.stringify({original,actual}));
    return actual;
  };
  await page.getByPlaceholder('Synthetic field 25').scrollIntoViewIfNeeded();
  const down=await unchanged('scrolling editor down');
  assert.ok(down.documentScroll>original.documentScroll+250,'Editor actually scrolled');
  assert.ok(down.stageTop<original.stageTop-100,'Sticky stage position actually moved');
  await page.getByPlaceholder('Synthetic field 25').fill('Editor still interactive');
  await page.getByRole('button',{name:'Halaman berikutnya'}).click();
  await page.waitForFunction(()=>document.querySelector('.document-page-navigation span')?.textContent?.includes('Halaman 2 /'));
  await unchanged('navigating preview');
  await page.getByRole('button',{name:'Halaman sebelumnya'}).click();
  await page.waitForFunction(()=>document.querySelector('.document-page-navigation span')?.textContent?.includes('Halaman 1 /'));
  await page.getByPlaceholder('Synthetic field 1',{exact:true}).scrollIntoViewIfNeeded();
  await unchanged('scrolling editor up');
  await page.getByRole('slider',{name:'Zoom pratinjau dokumen'}).focus();
  await page.keyboard.press('End');
  await page.waitForFunction(original=>document.querySelector('[data-preview-page="1"]').getBoundingClientRect().width>original.width*1.8,original);
  assert.equal((await geometry()).zoom,200);
  await page.keyboard.press('Home');
  await page.waitForFunction(original=>document.querySelector('[data-preview-page="1"]').getBoundingClientRect().width<original.width*.6,original);
  for(let i=0;i<10;i++)await page.keyboard.press('ArrowRight');
  await page.waitForFunction(original=>Math.abs(document.querySelector('[data-preview-page="1"]').getBoundingClientRect().width-original.width)<1,original);
  await page.evaluate(()=>window.scrollTo(0,0));
  await unchanged('return to original scroll');
  const full=page.getByRole('button',{name:'Layar penuh',exact:true});
  await full.click();
  await page.waitForFunction(()=>Boolean(document.fullscreenElement));
  await fit();
  assert.equal((await geometry()).zoom,100);
  assert.ok((await geometry()).height>=original.height,'Fullscreen expands the fitted page');
  await page.getByRole('button',{name:'Keluar dari layar penuh',exact:true}).click();
  await page.waitForFunction(()=>!document.fullscreenElement);
  await unchanged('exiting fullscreen');
  await page.setViewportSize({width:900,height:650});
  await fit();
  assert.equal((await geometry()).zoom,100);
  assert.ok((await geometry()).stageBottom<=651,'Resized stage fits visible viewport');
  await page.setViewportSize({width:1440,height:950});
  await fit();
  await unchanged('return to original viewport');
  console.log('Long editor, sticky preview, page navigation and explicit zoom remain stable');
  assert.deepEqual(errors,[]);
}finally{await browser?.close();await server.close();}
