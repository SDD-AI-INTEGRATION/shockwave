import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {createServer} from 'vite';
const require=createRequire(import.meta.url);
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const fixture='/@fs/'+resolve('scripts/fixtures/signature-modules.tsx').replaceAll('\\','/');
const server=await createServer({mode:'self-hosted',server:{host:'127.0.0.1',port:18190,strictPort:false,hmr:false},plugins:[{name:'signature-test-page',configureServer(server){server.middlewares.use('/__signature-test',async(req,res)=>{res.setHeader('Content-Type','text/html');res.end(await server.transformIndexHtml('/__signature-test','<!doctype html><html><body><div id="root"></div><script type="module" src="'+fixture+'"></script></body></html>'));});}}]});
let browser;
try{
  await server.listen();
  const origin='http://127.0.0.1:'+server.httpServer.address().port;
  browser=await chromium.launch({headless:true});
  const page=await browser.newPage({viewport:{width:1440,height:950},hasTouch:true});
  const errors=[];page.on('pageerror',err=>errors.push(err.message));
  const person={id:'00000000-0000-4000-8000-000000000003',name:'QA Person',title:'QA Role',department:'QA Dept',unit:'QA Dept'};
  await page.route('**/api/**',async route=>{
    const request=route.request(),url=new URL(request.url());
    if(url.pathname==='/api/lessons'&&request.method()==='GET')return route.fulfill({json:{projects:[{id:'00000000-0000-4000-8000-000000000001',name:'Synthetic signature project',pm:'QA Person'}],records:[]}});
    if(url.pathname==='/api/v1/document-directory')return route.fulfill({json:[{pm:[person],authors:[person],signers:[person],riskProjectId:url.searchParams.get('riskProjectId'),riskProjectAuthor:person}]});
    if(url.pathname.startsWith('/api/v1/documents/')&&request.method()==='GET')return route.fulfill({json:[]});
    if(url.pathname.startsWith('/api/v1/documents/')&&request.method()==='PUT'){
      const payload=request.postDataJSON();return route.fulfill({json:{id:url.pathname.split('/').at(-1),version:payload.version+1,updated:new Date().toISOString(),data:payload.data}});
    }
    return route.fulfill({status:404,json:{message:'No endpoint in signature fixture'}});
  });
  const png=await page.evaluate(()=>{const c=document.createElement('canvas');c.width=120;c.height=40;const ctx=c.getContext('2d');ctx.fillStyle='#102052';ctx.fillRect(5,5,110,4);return c.toDataURL('image/png').split(',')[1]});
  const sample={name:'synthetic.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')};
  const session=await page.context().newCDPSession(page);
  async function choose(trigger,label,option){
    await trigger.click();
    await page.getByRole('combobox',{name:label}).fill(option);
    await page.getByRole('option',{name:new RegExp(option,'i')}).last().click();
  }
  async function draw(field,touch=false){
    const canvas=field.locator('canvas');
    await canvas.scrollIntoViewIfNeeded();
    const box=await canvas.boundingBox();
    const x=box.x+box.width*.22,y=box.y+box.height*.43;
    if(touch){
      await session.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
      await session.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:x+box.width*.4,y:y+box.height*.22}]});
      await session.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    }else{
      await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x+box.width*.4,y+box.height*.22,{steps:8});await page.mouse.up();
    }
    await field.locator('img').waitFor({state:'visible'});
    assert.match(await field.locator('img').getAttribute('src'),/^data:image\/png;base64,/);
  }
  async function clear(field){
    await field.getByRole('button',{name:/Hapus tanda tangan/}).click();
    await field.locator('canvas').waitFor({state:'visible'});
  }
  for(const kind of ['assignment','risk','mom','lesson']){
    await page.setViewportSize({width:1440,height:950});
    await page.goto(origin+'/__signature-test?kind='+kind);
    if(kind==='assignment')await choose(page.locator('.document-editor-pane').getByRole('button',{name:/^Nama:/}),'Cari nama','QA Person');
    if(kind==='risk')await choose(page.locator('#risk-author'),'Cari nama','QA Person');
    if(kind==='lesson')await choose(page.locator('#ll-project'),'Cari proyek','Synthetic signature project');
    if(kind==='mom'){
      const approval=page.locator('.mom-editor-section').filter({has:page.getByRole('heading',{name:'Persetujuan pelanggan',exact:true})});
      await approval.locator('select').click();
      await page.getByRole('combobox',{name:'Cari blok persetujuan'}).fill('Tampilkan');
      await page.getByRole('listbox',{name:'Blok persetujuan'}).getByRole('option',{name:'Tampilkan',exact:true}).click();
    }
    const fields=page.locator('.document-editor-pane .signature-field');
    await fields.first().waitFor({state:'visible'});
    assert.equal(await fields.count(),kind==='mom'?4:1);
    for(let index=0;index<await fields.count();index++){
      const field=fields.nth(index),canvas=field.locator('canvas');
      const geometry=await canvas.evaluate(el=>({width:el.getBoundingClientRect().width,height:el.getBoundingClientRect().height,w:el.width,h:el.height}));
      assert.deepEqual({w:geometry.w,h:geometry.h},{w:440,h:130});
      assert.ok(Math.abs(geometry.width-440)<=1&&Math.abs(geometry.height-130)<=1,kind+' desktop geometry '+JSON.stringify(geometry));
      assert.equal(await canvas.getAttribute('aria-disabled'),'false');
    }
    const first=fields.first();
    await draw(first);await clear(first);
    await first.locator('input[type=file]').setInputFiles(sample);
    await first.locator('img').waitFor({state:'visible'});
    assert.match(await first.locator('img').getAttribute('src'),/^data:image\/webp;base64,/);
    await clear(first);
    await page.setViewportSize({width:400,height:780});
    // Compact workspace shows the editor pane; its signature must fit and retain the same ratio.
    await first.locator('canvas').waitFor({state:'visible'});
    const mobile=await first.locator('canvas').evaluate(el=>({width:el.getBoundingClientRect().width,height:el.getBoundingClientRect().height,card:el.parentElement.clientWidth}));
    assert.ok(mobile.width<=mobile.card&&mobile.width<440&&Math.abs(mobile.width/mobile.height-440/130)<.05,kind+' mobile geometry '+JSON.stringify(mobile));
    await draw(first,true);await clear(first);
    console.log(kind+' desktop + touch drawing/upload/clear verified');
  }
  // Genuine read-only existing modules cannot accept drawing/upload.
  for(const kind of ['assignment','risk','mom']){
    await page.setViewportSize({width:1440,height:950});
    await page.goto(origin+'/__signature-test?kind='+kind+'&readonly=1');
    const field=page.locator('.document-editor-pane .signature-field').first(),canvas=field.locator('canvas');
    await canvas.waitFor({state:'visible'});
    assert.equal(await canvas.getAttribute('aria-disabled'),'true');
    assert.equal(await field.locator('input[type=file]').isEnabled(),false);
    await canvas.scrollIntoViewIfNeeded();
    const box=await canvas.boundingBox();await page.mouse.click(box.x+box.width/2,box.y+box.height/2);
    assert.equal(await field.locator('img').count(),0);
  }
  await page.goto(origin+'/__signature-test?kind=lesson');
  const unselected=page.locator('.signature-field').first();
  await unselected.locator('canvas').waitFor({state:'visible'});
  assert.equal(await unselected.locator('canvas').getAttribute('aria-disabled'),'true');
  assert.equal(await unselected.locator('input[type=file]').isEnabled(),false);
  assert.deepEqual(errors,[]);
  console.log('Readonly and unassigned signer guards preserved');
}finally{await browser?.close();await server.close();}