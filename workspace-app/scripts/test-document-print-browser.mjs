// Real browser popup, PDF rendering and main app interaction with synthetic data only.
// Native print UI is stubbed, since a headless browser cannot verify OS dialog behavior.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {createServer} from 'vite';
const require=createRequire(import.meta.url);
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const fixture='/@fs/'+resolve('scripts/fixtures/document-print.tsx').replaceAll('\\','/');
const server=await createServer({mode:'self-hosted',server:{host:'127.0.0.1',port:0,strictPort:true},plugins:[{name:'print-test-page',configureServer(server){server.middlewares.use('/__print-test',async(req,res)=>{res.setHeader('Content-Type','text/html');res.end(await server.transformIndexHtml('/__print-test','<!doctype html><html><body><div id="root"></div><script type="module" src="'+fixture+'"></script></body></html>'));});}}]});
let browser;
try {
  await server.listen();
  const origin='http://127.0.0.1:'+server.httpServer.address().port;
  browser=await chromium.launch({headless:true});
  const page=await browser.newPage({viewport:{width:1200,height:800}});
  await page.route('**/api/**',route=>route.abort());
  const errors=[];page.on('pageerror',err=>errors.push(err.message));
  await page.addInitScript(()=>{
    const original=window.open.bind(window);
    window.__printCalls=0;
    window.__popupCalls=0;
    window.__popupBlocked=false;
    window.open=(...args)=>{
      window.__popupCalls++;
      if(window.__popupBlocked)return null;
      const popup=original(...args);
      if(popup)popup.print=()=>{window.__printCalls++};
      return popup;
    };
  });
  await page.goto(origin+'/__print-test');
  const print=page.getByRole('button',{name:'Cetak',exact:true});
  const input=page.getByLabel('Synthetic input');
  for(let i=1;i<=2;i++){
    const popupPromise=page.waitForEvent('popup');
    await print.click();
    const popup=await popupPromise;
    await popup.locator('canvas').first().waitFor({state:'visible'});
    await popup.getByRole('button',{name:'Cetak',exact:true}).waitFor({state:'visible'});
    await page.waitForFunction(()=>!document.querySelector('button').disabled);
    assert.equal(await page.evaluate(()=>window.__printCalls),i-1,'Opening preview cannot trigger a blocking native print dialog');
    assert.equal(await popup.evaluate(()=>window.opener===null),true);
    await input.fill('interactive while popup open '+i);
    assert.equal(await input.inputValue(),'interactive while popup open '+i);
    await popup.getByRole('button',{name:'Cetak',exact:true}).click();
    assert.equal(await page.evaluate(()=>window.__printCalls),i,'Explicit popup print retains native printing');
    await popup.close();
  }
  await page.evaluate(()=>{window.__popupBlocked=true});
  await print.click();
  await page.getByRole('alert').filter({hasText:'Izinkan jendela baru'}).waitFor({state:'visible'});
  assert.equal(await print.isEnabled(),true);
  await input.fill('interactive after blocked popup');
  assert.equal(await input.inputValue(),'interactive after blocked popup');
  await page.goto(origin+'/__print-test?broken=1');
  const failedPopup=page.waitForEvent('popup');
  await page.getByRole('button',{name:'Cetak',exact:true}).click();
  const failed=await failedPopup;
  await page.getByRole('alert').filter({hasText:'Synthetic PDF failure'}).waitFor({state:'visible'});
  assert.equal(failed.isClosed(),true);
  assert.equal(await page.getByRole('button',{name:'Cetak',exact:true}).isEnabled(),true);
  await page.getByLabel('Synthetic input').fill('interactive after PDF failure');
  assert.deepEqual(errors,[]);
  console.log('Print preview, repeated print, explicit native action, popup blocking and PDF failure recovery passed');
}finally{await browser?.close();await server.close();}