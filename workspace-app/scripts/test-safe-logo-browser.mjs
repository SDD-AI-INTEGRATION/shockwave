// Synthetic security regression. No outside URLs or live API requests may occur.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {createServer} from 'vite';
import {unzipSync} from 'fflate';
const require=createRequire(new URL('../../self-hosted/package.json',import.meta.url));
const {chromium}=require('playwright');
const fixture='/@fs/'+resolve('scripts/fixtures/safe-logo.tsx').replaceAll('\\','/');
const server=await createServer({mode:'self-hosted',cacheDir:'node_modules/.vite-safe-logo',server:{host:'127.0.0.1',port:0,strictPort:true},plugins:[{name:'safe-logo-fixture',configureServer(server){server.middlewares.use('/__safe-logo-test',async(req,res)=>{res.setHeader('Content-Type','text/html');res.end(await server.transformIndexHtml('/__safe-logo-test','<!doctype html><html><body><div id="root"></div><script type="module" src="'+fixture+'"></script></body></html>'));});}}]});
let browser;
try{
  await server.listen();const origin='http://127.0.0.1:'+server.httpServer.address().port;
  browser=await chromium.launch({headless:true});const page=await browser.newPage({viewport:{width:1280,height:900}});
  const unexpected=[];const errors=[];page.on('pageerror',error=>errors.push(error.message));
  await page.route('**/*',route=>{const url=route.request().url();if(url.startsWith(origin)||url.startsWith('data:')||url.startsWith('blob:'))return route.continue();unexpected.push(url);return route.abort();});
  await page.route('**/api/**',route=>{unexpected.push(route.request().url());return route.abort();});
  await page.goto(origin+'/__safe-logo-test');
  await page.waitForFunction(()=>Boolean(window.renderLogo));
  const values=await page.evaluate(()=>['image/png','image/jpeg','image/webp'].map(mime=>window.makeLogo(mime)));
  for(const [i,value] of values.entries()){
    assert.ok(value.startsWith(['data:image/png','data:image/jpeg','data:image/webp'][i]));
    assert.equal(await page.evaluate(value=>window.safeLogo(value),value),true);
    await page.evaluate(value=>window.renderLogo(value,'all'),value);
    await page.evaluate(()=>window.waitLogos());
    const result=await page.locator('#module-logos [data-sink]').evaluateAll(sections=>sections.map(section=>({sink:section.dataset.sink,images:[...section.querySelectorAll('img.paper-logo,img.document-logo-preview')].map(img=>img.getAttribute('src'))})));
    assert.equal(result.length,9);
    for(const item of result){assert.ok(item.images.length>=1,item.sink);for(const src of item.images)assert.ok(src.startsWith('data:image/png;base64,'),item.sink+' safe browser-generated PNG');}
    console.log('PASS raster '+i+' reconstructed all actual logo module sinks');
  }
  const png=values[0];
  const malformed=png.slice(0,-8)+'AAAAAAAA';
  const huge='data:image/png;base64,'+'A'.repeat(1500004);
  const invalid=['','javascript:alert(1)','https://malicious.invalid/beacon.png','//malicious.invalid/beacon.png','/user/other.png','blob:https://malicious.invalid/123','data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=','data:text/html;base64,PGh0bWw+','data:image/png;base64,abcd',malformed,huge,values[2].replace('image/webp','image/png')];
  for(const value of invalid){
    assert.equal(await page.evaluate(value=>window.safeLogo(value),value),false);
    await page.evaluate(value=>window.renderLogo(value,'single'),value);
    await page.evaluate(()=>window.waitLogos());
    assert.equal(await page.locator('.paper-logo').count(),0);
  }
  const malicious='https://malicious.invalid/beacon.png';
  await page.evaluate(value=>window.renderLogo(value,'all'),malicious);
  await page.evaluate(()=>window.waitLogos());
  assert.equal(await page.locator('#module-logos img.paper-logo,#module-logos img.document-logo-preview').count(),0);
  // Valid -> invalid rapidly must not display stale decoded logo.
  await page.evaluate(([valid,invalid])=>{window.renderLogo(valid,'single');window.renderLogo(invalid,'single')},[png,malicious]);
  await page.waitForTimeout(150);
  assert.equal(await page.locator('.paper-logo').count(),0);
  await page.evaluate(()=>window.renderLogo('/brand/sdd.png','single'));
  assert.equal(await page.locator('.paper-logo').getAttribute('src'),'/brand/sdd.png');
  for(const kind of ['documents','bast']){
    await page.evaluate(([kind,logo])=>window.renderLogo(logo,kind),[kind,png]);
    if(kind==='bast'){const templates=page.locator('.bast-template-selectors select').last();assert.equal(await templates.locator('option[value=bast2]').count(),0,'historical BAST 2 cannot be created');await templates.selectOption('bast1');}
    const toggle=page.locator('.document-toolbar').getByRole('checkbox',{name:/Tampilkan logo/i});
    await toggle.check();
    await page.evaluate(()=>window.waitLogos());
    assert.ok((await page.locator('.document-page-source .paper-logo').getAttribute('src')).startsWith('data:image/png;base64,'));
    await page.evaluate(([kind,logo])=>window.renderLogo(logo,kind),[kind,malicious]);
    await page.evaluate(()=>window.waitLogos());
    assert.equal(await page.locator('.document-page-source .paper-logo').count(),0);
  }
  const pdf=await page.evaluate(value=>window.safePdf(value),values[2]);
  assert.equal(Buffer.from(pdf.bytes).toString(),'%PDF-');assert.ok(pdf.src.startsWith('data:image/png;base64,'));
  for(const value of [values[2],malicious]){
    const exports=await page.evaluate(value=>window.safeExports(value),value);
    for(const output of exports){const files=Object.keys(unzipSync(Uint8Array.from(output)));assert.equal(files.some(name=>/^(word|xl)\/media\/.+\.png$/i.test(name)),value===values[2]);}
  }
  assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);
  console.log('PASS malicious URLs rejected/no external requests; stale state prevented; PDF wait barrier and actual Word/Excel media verified');
}finally{await browser?.close();await server.close();}
