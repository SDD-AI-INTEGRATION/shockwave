import assert from 'node:assert/strict';
import {createRequire} from 'node:module';import {resolve} from 'node:path';import {createServer} from 'vite';
const require=createRequire(import.meta.url),{chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const fixture='/@fs/'+resolve('scripts/fixtures/restyle-pillar-drill.tsx').replaceAll('\\','/');
const server=await createServer({mode:'self-hosted',cacheDir:'node_modules/.vite-restyle-pillar-drill',server:{host:'127.0.0.1',port:53184,strictPort:true},plugins:[{name:'restyle-pillar-qa',configureServer(server){server.middlewares.use('/__pillar-test',async(req,res)=>{res.setHeader('Content-Type','text/html');res.end(await server.transformIndexHtml('/__pillar-test','<!doctype html><html><body><div id="root"></div><script type="module" src="'+fixture+'"></script></body></html>'));});}}]});
let browser;try{await server.listen();browser=await chromium.launch({headless:true});const page=await browser.newPage({viewport:{width:1440,height:900}});await page.goto('http://127.0.0.1:'+server.httpServer.address().port+'/__pillar-test');
const all='A-positive,A-negative,A-native,B-negative';
for(const [title,label,value,cohort] of [
['Jumlah proyek per pilar','IT Infrastructure','3','A-positive,A-negative,A-native'],
['Kontrak porsi 2027 per pilar','IT Infrastructure','120','A-positive,A-negative'],
['Jumlah proyek per pilar yang memiliki potensi revenue','IT Infrastructure','1','A-positive'],
['Potensi revenue belum terealisasi per pilar','IT Infrastructure','30','A-positive,A-negative'],
['Potensi revenue belum terealisasi per pilar','Managed Services','-10','B-negative']
]){const card=page.getByRole('region',{name:title,exact:true});await card.waitFor();const choice=card.getByRole('button',{name:new RegExp('^'+label)});assert.ok((await choice.innerText()).includes(value));await choice.click();assert.equal(await page.locator('#selected').innerText(),cohort);await choice.focus();await choice.press('Enter');assert.equal(await page.locator('#selected').innerText(),all);}
const net=page.getByRole('region',{name:'Potensi revenue belum terealisasi per pilar',exact:true});await net.locator('.recharts-sector').first().waitFor({state:'visible'});assert.equal(await net.locator('.recharts-sector').count(),1,'negative series uses neutral empty donut, not a misleading ratio');assert.equal(await net.locator('.admin-dashboard-ring>span').innerText(),'20');
const detail=page.getByRole('region',{name:'Rincian pilar dan subpilar',exact:true});
const infra=detail.locator('.pillar-detail-group').filter({hasText:'IT Infrastructure'});
const toggle=infra.getByRole('button',{name:'IT Infrastructure',exact:true});
assert.equal(await toggle.getAttribute('aria-expanded'),'false');
assert.equal(await infra.locator('.pillar-metric-track>span').first().evaluate(el=>el.style.width),'100%','One project of one with potential revenue');
await toggle.click();assert.equal(await toggle.getAttribute('aria-expanded'),'true');
assert.ok(await infra.locator('.admin-dashboard-subpillar').count()>0);
const num=infra.locator('tr').first().locator('.pillar-metric-cell').first().getByRole('button');
await num.click();assert.equal(await page.locator('#selected').innerText(),'A-positive');
await num.press('Enter');assert.equal(await page.locator('#selected').innerText(),all);
await toggle.click();assert.equal(await toggle.getAttribute('aria-expanded'),'false');
console.log('PASS all four pillar metrics, signed net, native/report cohorts, keyboard drill clear, negative donut suppression');
}finally{await browser?.close();await server.close();}
