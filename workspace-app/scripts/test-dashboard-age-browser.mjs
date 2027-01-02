import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {createServer} from 'vite';
const require=createRequire(import.meta.url);
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const ExcelJS=require('exceljs');
const fixture='/@fs/'+resolve('scripts/fixtures/dashboard-age.tsx').replaceAll('\\','/');
const server=await createServer({mode:'self-hosted',cacheDir:'node_modules/.vite-dashboard-age',server:{host:'127.0.0.1',port:0,strictPort:true},plugins:[{name:'dashboard-age-fixture',configureServer(server){server.middlewares.use('/__dashboard-test',async(req,res)=>{res.setHeader('Content-Type','text/html');res.end(await server.transformIndexHtml('/__dashboard-test','<!doctype html><html><body><div id="root"></div><script type="module" src="'+fixture+'"></script></body></html>'));});}}]});
const snapshot={id:'qa-report',year:2027,month:6,revision:1,created_at:'2027-06-01T00:00:00Z',is_active:true};
function row(i,name,start,status,finance){const v=Array(34).fill(null);v[1]='QA-'+i;v[2]=name;v[3]='Alias '+i;v[4]='Synthetic customer';v[6]='IT Infrastructure';v[7]='Software Development (In)';v[8]=start;v[9]='2026-02-28';v[24]=status;v[25]=i%2?'Y':'Tidak';v[26]=i%2?'LKP':'Lengkap';v[28]='Synthetic PM';v[30]='Kuning';v[5]='QA Division with four words';v[33]='one two three four five six seven eight nine ten eleven twelve thirteen fourteen';return {source_row:i+2,project_code:'QA-'+i,project_id:'qa-'+i,source_values:v,contract_amount:finance?'100000000':null,actual_amount:finance?'20000000':null,monthly_amounts:Array(12).fill(null),paid_through_cutoff:null};}
let browser;
try{
 await server.listen();const origin='http://127.0.0.1:'+server.httpServer.address().port;
 browser=await chromium.launch({headless:true});
 for(const role of ['admin','staff','scoped','multi']){
   const finance=role==='admin'||role==='staff';const year=role==='staff'?2028:2027;const period={...snapshot,year};
   const page=await browser.newPage({viewport:{width:1440,height:900}});let targets=0;
   const rows=[row(1,'Old project','2000-01-01','Open',finance),row(2,'Closed project','2000-01-01','Close',finance),row(3,'Unknown project',null,'Open',finance),...Array.from({length:12},(_,i)=>row(i+4,'Extra '+(i+1),'2000-01-01','Close',finance))];
   if(role==='multi')rows[1].source_values[28]='Second PM';
   await page.route('**/api/**',r=>{assert.equal(r.request().method(),'GET');const url=new URL(r.request().url());if(url.pathname.endsWith('/portfolio-periods'))return r.fulfill({json:[period]});if(url.pathname.endsWith('/portfolio-snapshot'))return r.fulfill({json:{snapshot:period,scope:role==='admin'?'all':'visible',rows}});if(url.pathname.endsWith('/portfolio-target')){targets++;return r.fulfill({json:{target:{year,amount:400000000,weights:[25,25,25,25]},period:{year,month:6}}});}return r.fulfill({json:[]});});
   await page.goto(origin+'/__dashboard-test?withOperationalStatus=1&role='+role);
   await page.getByRole('heading',{name:'Ringkasan '+year,exact:true}).waitFor();
   const summaryCard=page.getByRole('region',{name:'Ringkasan '+year,exact:true});assert.equal(await summaryCard.getAttribute('data-slot'),'card');assert.equal(await summaryCard.locator('[data-slot=card-header]').count(),1);assert.equal(await summaryCard.locator('[data-slot=card-content]').count(),1);assert.equal(await summaryCard.locator('[data-slot=card-footer]').count(),0);assert.ok(await page.locator('[data-slot=card-footer]').count()>0,'meaningful footers exist');
   const tiles=summaryCard.locator('dl>div');
   assert.equal(await tiles.count(),4,'Four summary statistic tiles');
   const tilePaint=()=>tiles.evaluateAll(els=>els.map(el=>({background:getComputedStyle(el).backgroundImage,color:getComputedStyle(el.querySelector('dd')).color,overflow:el.scrollWidth-el.clientWidth})));
   const lightTiles=await tilePaint();
   assert.equal(new Set(lightTiles.map(t=>t.background)).size,4,'Four distinct gradient cards');
   assert.ok(lightTiles.every(t=>t.background.includes('linear-gradient')&&t.background.includes('radial-gradient')&&t.overflow<=2),'Gradient and geometric artwork fit the statistic tiles');
   await page.emulateMedia({reducedMotion:'no-preference'});
   await tiles.first().hover();await page.waitForTimeout(230);
   assert.match(await tiles.first().evaluate(el=>getComputedStyle(el).transform),/matrix.*-3\)/,'Card lifts on hover');
   await page.emulateMedia({reducedMotion:'reduce'});assert.equal(await tiles.first().evaluate(el=>getComputedStyle(el).transform),'none','Reduced motion suppresses lift');
   await page.emulateMedia({reducedMotion:'no-preference'});await page.mouse.move(0,0);
   await page.evaluate(()=>document.documentElement.dataset.theme='dark');
   const darkTiles=await tilePaint();assert.ok(darkTiles.every((t,i)=>t.background!==lightTiles[i].background&&t.color==='rgb(250, 250, 250)'),'Neutral dark gradients with light text');
   await page.evaluate(()=>document.documentElement.dataset.theme='light');
   if(role==='admin'&&process.env.KPI_QA_SCREENSHOT){
     const potential=page.getByRole('region',{name:'Potensi revenue',exact:true});
     await summaryCard.screenshot({path:process.env.KPI_QA_SCREENSHOT+'-summary.png',animations:'disabled'});
     await potential.screenshot({path:process.env.KPI_QA_SCREENSHOT+'-potential.png',animations:'disabled'});
   }
   assert.equal(await page.getByRole('heading',{name:'Ringkasan portofolio',exact:true}).count(),0);
   const linkedEye=page.getByRole('link',{name:/Buka Detail Operasional.*Old project/});await linkedEye.waitFor();
   assert.equal(await linkedEye.getAttribute('href'),'#operations/qa-1/detail');
   assert.equal(await linkedEye.locator('..').locator('button,a').count(),1,'Only one Dashboard action for a linked project');
   assert.equal(await page.locator('.portfolio-operational-group>.portfolio-card-grid>article').count(),finance?3:2);
   const header=page.locator('#admin-dashboard-projects thead th.col-number');await header.waitFor();
   for(const accent of ['violet','teal']){await page.evaluate(value=>document.documentElement.dataset.accent=value,accent);const numberColor=await header.evaluate(el=>getComputedStyle(el).backgroundColor);const adjacent=await page.locator('#admin-dashboard-projects thead th').nth(1).evaluate(el=>getComputedStyle(el).backgroundColor);assert.equal(numberColor,adjacent);}
   assert.equal(await page.locator('#admin-dashboard-projects table').getAttribute('data-table-engine'),'tanstack');
   await page.locator('.admin-dashboard-ring [data-chart-engine=recharts] .recharts-sector').first().waitFor({state:'visible'});
   const renderedCharts=await page.locator('[data-chart-engine=recharts]').count();assert.ok(renderedCharts>=8,'dashboard visuals use Recharts');
   await page.locator('[data-chart-engine=recharts] .recharts-bar-rectangle').first().waitFor({state:'visible'});
   const distribution=page.locator('.admin-dashboard-distribution-body').first();await distribution.waitFor();const parts=await distribution.evaluate(el=>[...el.children].map(child=>child.getBoundingClientRect().x));assert.ok(parts[1]>parts[0],'Donut legend is to the right on desktop');
   const targetHeading=page.locator('.portfolio-target-heading').first();if(await targetHeading.count()){const alignment=await targetHeading.evaluate(el=>{const [title,value]=el.children;return {title:title.getBoundingClientRect().x,value:value.getBoundingClientRect().x}});assert.ok(alignment.value>alignment.title,'target value stays to the right on desktop');}
   const risk=page.getByRole('region',{name:'Risk',exact:true});
   const bauSector=risk.locator('.restyle-donut .recharts-sector[fill="#ffffff"]').first();await bauSector.waitFor({state:'visible'});assert.notEqual(await bauSector.getAttribute('stroke'),'none','BAU white retains visible outline in light mode');
   assert.equal(await page.locator('.portfolio-filter-grid fieldset').count(),0);
   const filters=page.locator('.portfolio-flat-filters .portfolio-multi-filter');
   assert.ok(await filters.count()>=8);
   for(const name of ['Stat Proy Semua','Pilar Semua','Stat Opr Semua'])assert.equal(await page.getByRole('button',{name,exact:true}).count(),1);
   const geometry=await filters.evaluateAll(els=>els.map(el=>{const r=el.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width}}));
   assert.ok(geometry.every(g=>g.w>0&&Math.abs(g.w-geometry[0].w)<2),'Individual filters have consistent width');
   assert.equal(geometry.filter(g=>Math.abs(g.y-geometry[0].y)<2).length,6,'Exactly six filter columns on desktop');
   const boundaries=await page.evaluate(()=>{const a=document.querySelector('.portfolio-operational-group');const b=document.querySelector('#admin-dashboard-projects');return [a.getBoundingClientRect().left,a.getBoundingClientRect().right,b.getBoundingClientRect().left,b.getBoundingClientRect().right]});
   assert.ok(Math.abs(boundaries[0]-boundaries[2])<3&&Math.abs(boundaries[1]-boundaries[3])<3,'Cards align with project table');
   await risk.getByRole('table').waitFor();
   assert.equal(await risk.getByRole('row').filter({hasText:'Perlu Atensi'}).getByRole('cell').first().innerText(),'1');
   const box=await page.locator('.admin-dashboard-risk-charts').evaluate(el=>Array.from(el.children).map(c=>c.getBoundingClientRect().width));assert.ok(Math.abs(box[0]-box[1])<2);
   assert.equal(await page.getByRole('button',{name:'PM Semua',exact:true}).count(),role==='admin'||role==='multi'?1:0);
   assert.equal(await page.getByRole('region',{name:/^Pembagian target/}).count(),role==='admin'?1:0);
   await risk.getByRole('button',{name:/^Risk Perlu Atensi/}).click();
   await page.locator('table.data-table').getByText('Old project',{exact:false}).waitFor();
   assert.equal(await page.locator('table.data-table').getByText('Closed project',{exact:false}).count(),0);
   await risk.getByRole('button',{name:/^Risk Perlu Atensi/}).click();
   const pie=risk.getByRole('group',{name:'Risk berdasarkan jumlah proyek'});
   await pie.getByRole('button',{name:/^Diagram Risk Perlu Atensi/}).press('Enter');
   assert.equal(await page.locator('table.data-table').getByText('Closed project',{exact:false}).count(),0);
   await pie.getByRole('button',{name:/^Diagram Risk Perlu Atensi/}).press('Enter');
   assert.ok(await risk.getByRole('columnheader',{name:'Kontrak porsi '+year}).count());
   assert.equal(await risk.getByRole('row').filter({hasText:'Perlu Atensi'}).getByRole('cell').last().innerText(),finance?'100':'—');
   const age=page.getByRole('region',{name:'Usia Proyek',exact:true});
   assert.equal(await risk.getByText(/Usia Merah = Perlu Atensi/).count(),0);
   assert.equal(await age.getByText(/BA positif adalah/).count(),0);
   assert.equal(await page.getByText(/Target adalah target korporat; realisasi|Realisasi sebagian baris hasil filter/).count(),0);
   if(finance)assert.equal(await age.getByText('Porsi Potensi Revenue yang Belum Terealisasi Menurut Usia Proyek',{exact:true}).count(),1);
   const ageGeometry=await age.locator('.collection-risk-layout').evaluate(el=>({ring:el.querySelector('.collection-risk-ring').getBoundingClientRect().width,cards:Array.from(el.querySelectorAll('.collection-risk-card'),c=>{const r=c.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width}})}));
   assert.ok(ageGeometry.ring>=180,'Donut chart should have more space');
   assert.ok(ageGeometry.cards.every((c,i)=>Math.abs(c.x-ageGeometry.cards[0].x)<1&&(!i||c.y>ageGeometry.cards[i-1].y)),'Age categories should be vertical');
   await age.getByRole('button',{name:'Risiko Merah',exact:true}).click();
   assert.equal(await page.locator('table.data-table').getByText('Closed project',{exact:false}).count(),0);
   await age.getByRole('button',{name:'Risiko Merah',exact:true}).click();
   await page.getByRole('button',{name:'Risk Semua',exact:true}).click();
   const riskSearch=page.getByRole('searchbox',{name:'Cari Risk',exact:true});
   await riskSearch.fill('atensi');
   assert.equal(await page.getByRole('checkbox',{name:'BAU',exact:true}).count(),0);
   await page.getByRole('checkbox',{name:'Perlu Atensi',exact:true}).check();
   await riskSearch.press('Escape');
   assert.equal(await page.locator('table.data-table').getByText('Closed project',{exact:false}).count(),0);
   await page.getByRole('button',{name:'Reset filter portofolio',exact:true}).click();
   const table=page.locator('table.data-table');
   const oldRow=table.getByRole('row').filter({hasText:'Old project'});assert.equal(await oldRow.locator('td[data-column-id="status"]').innerText(),'Aktif');assert.equal(await oldRow.locator('td[data-column-id="operational-status"]').innerText(),'Closed');
   await page.getByRole('button',{name:'Stat Opr Semua',exact:true}).click();await page.getByRole('checkbox',{name:'Closed',exact:true}).check();await page.getByRole('searchbox',{name:'Cari Stat Opr'}).press('Escape');assert.equal(await table.getByText('Closed project',{exact:false}).count(),0);assert.equal(await table.getByText('Old project',{exact:false}).count(),1);await page.getByRole('button',{name:'Reset filter portofolio',exact:true}).click();const headers=await table.locator('thead th').allTextContents();
   for(const label of ['Desc','Cust','Div','Usia','Risk','Dept','PM','Stat Proy','Stat Opr'])assert.ok(headers.some(h=>h.includes(label)),label);
   assert.ok(!headers.some(h=>/Cust\.|Div\.|Dok\.|Stat\.|Alias/.test(h)),'Retired punctuation and alias are absent');
   assert.equal(await table.locator('tbody').getByText(/Alias 1/).count(),0);
   assert.equal(await oldRow.locator('td[data-column-id="start"]').innerText(),'01/01/00');
   assert.equal(await oldRow.locator('td[data-column-id="end"]').innerText(),'31/12/27');
   assert.equal(await table.getByRole('row').filter({hasText:'Closed project'}).locator('td[data-column-id="end"]').innerText(),'28/02/26');
   assert.equal(await oldRow.locator('td[data-column-id="docs"]').innerText(),'LKP');
   if(finance){assert.equal(await oldRow.locator('td[data-column-id="billing"]').innerText(),'Y');assert.equal(await table.getByRole('row').filter({hasText:'Closed project'}).locator('td[data-column-id="billing"]').innerText(),'N');}
   const wordBreak=await table.locator('td:is([data-column-id="pillar"],[data-column-id="subpillar"])').evaluateAll(els=>els.every(el=>{
     const w=document.createTreeWalker(el,NodeFilter.SHOW_TEXT);let n;
     while((n=w.nextNode()))for(const m of n.textContent.matchAll(/\S+/g)){
       const r=document.createRange();r.setStart(n,m.index);r.setEnd(n,m.index+m[0].length);if(r.getClientRects().length>1)return false;
     }
     return el.scrollWidth<=el.clientWidth+1;
   }));assert.ok(wordBreak,'Each pillar/subpillar word fits without splitting or overflowing');
   const align=(id)=>table.locator('th[data-column-id="'+id+'"]').evaluate(el=>getComputedStyle(el).textAlign);
   for(const id of ['start','end','status','operational-status','conclusion','project-risk','detail','owner'])assert.equal(await align(id),'center',id);
   for(const id of ['name','pm','customer','division','code','pillar','subpillar'])assert.ok(['start','left'].includes(await align(id)),id);
   const group=await table.locator('td[data-column-id="division"]').first().textContent();assert.ok(group.split('\n').every(l=>l.trim().split(/\s+/).length<=3));
   const measured=await table.locator('th[data-column-id]').evaluateAll(els=>Object.fromEntries(els.map(el=>[el.dataset.columnId,el.getBoundingClientRect().width])));
   assert.ok(measured.number<=41&&measured.name<=165&&measured.start<=73&&measured['operational-status']<=71,'Reference Data Proyek uses compact widths');
   assert.ok(Object.values(measured).reduce((a,b)=>a+b,0)<=2250,'Default visible columns remain compact');
   const badges=await table.locator('td .pill,td .dashboard-risk-badge').evaluateAll(els=>els.every(el=>el.getBoundingClientRect().width<=el.closest('td').getBoundingClientRect().width));
   assert.ok(badges,'Status and Risk badges fit compact cells');
   const nameHead=table.locator('th[data-column-id="name"]');const resize=nameHead.getByRole('separator',{name:'Atur lebar Desc'});
   await resize.scrollIntoViewIfNeeded();const original=await nameHead.evaluate(el=>el.getBoundingClientRect().width);const resizeBox=await resize.boundingBox();assert.ok(resizeBox);
   await page.mouse.move(resizeBox.x+resizeBox.width/2,resizeBox.y+resizeBox.height/2);await page.mouse.down();await page.mouse.move(resizeBox.x+resizeBox.width/2+64,resizeBox.y+resizeBox.height/2,{steps:4});await page.mouse.up();
   const widened=await nameHead.evaluate(el=>el.getBoundingClientRect().width);assert.ok(widened>=original+60,'Drag resizes actual header: '+original+' -> '+widened+' accessible '+await resize.getAttribute('aria-valuenow'));
   const cellWidth=await table.locator('td[data-column-id="name"]').first().evaluate(el=>el.getBoundingClientRect().width);assert.ok(Math.abs(widened-cellWidth)<2,'Header and value width aligned');
   await resize.focus();await resize.press('ArrowLeft');const narrowed=await nameHead.evaluate(el=>el.getBoundingClientRect().width);assert.ok(narrowed<widened,'Keyboard adjusts width');
   assert.match(await page.evaluate(()=>Object.keys(localStorage).filter(k=>k.startsWith('shockwave:dashboard-column-widths:')).map(k=>localStorage.getItem(k)).join('')),/"name":/);
   await page.getByRole('button',{name:'Reset lebar kolom',exact:true}).click();assert.ok(Math.abs(await nameHead.evaluate(el=>el.getBoundingClientRect().width)-original)<2);
   if(finance){assert.ok(headers.some(h=>h.includes("Kont '"+String(year).slice(-2))));assert.equal(targets,1);assert.ok(['end','right'].includes(await align('contract')));assert.ok(headers.some(h=>h.includes('Stat Tagih')));assert.ok(!headers.some(h=>h.includes('Catatan SPK'))); }
   else{assert.equal(targets,0);assert.ok(!headers.some(h=>/Kont '|Real '|Stat Tagih|Ket Lalu|Ket Kini/.test(h)));}
   if(role==='staff'){
     const summary=page.getByRole('region',{name:'Ringkasan '+year,exact:true});
     assert.equal(await summary.locator('dl>div').filter({hasText:'Realisasi '+year+' (cakupan akses)'}).locator('dd').innerText(),'300');
     assert.equal(await summary.locator('dl>div').filter({hasText:'Target '+year+' (korporat)'}).locator('dd').innerText(),'400');
     assert.ok(!headers.some(h=>/Ket Lalu|Ket Kini|Catatan SPK/.test(h)));

   }
   await risk.getByRole('button',{name:/^Risk BAU/}).click();
   assert.equal(await page.locator('table.data-table tbody tr').count(),10,'Only first page is visible');
   assert.equal(await page.getByRole('button',{name:'Ekspor Excel',exact:true}).count(),1);
   const download=page.waitForEvent('download');await page.getByRole('button',{name:'Ekspor Excel',exact:true}).click();
   const book=new ExcelJS.Workbook();await book.xlsx.readFile(await(await download).path());const sheet=book.worksheets[0];
   assert.equal(sheet.rowCount,15,'Export includes 14 filtered rows across pagination');
   const exportedHeaders=sheet.getRow(1).values.slice(1);
   assert.ok(exportedHeaders.includes('Sales'),'Reference default includes Sales');assert.ok(!exportedHeaders.includes('Alias'),'Retired Alias is not exported in the Dashboard data view');
   assert.equal(exportedHeaders.includes('Jan'),false,'Hidden months are excluded from view export');
   assert.equal(exportedHeaders.includes('Ket Kini'),role==='admin');
   assert.equal(sheet.getColumn(exportedHeaders.indexOf('Awal')+1).numFmt,'dd/mm/yy');
   assert.equal(sheet.getRow(2).getCell(exportedHeaders.indexOf('Dok')+1).text,'LKP');
   if(finance)assert.ok(['Y','N'].includes(sheet.getRow(2).getCell(exportedHeaders.indexOf('Stat Tagih')+1).text));
   assert.ok(exportedHeaders.includes('Stat Opr'));assert.deepEqual(exportedHeaders,headers.map(h=>h.trim()).filter(h=>h!=='Aksi'),'Export follows visible table order');
   assert.ok(!JSON.stringify(sheet.getSheetValues()).includes('Old project'),'Excluded risk row must not export');
   assert.equal(await page.getByRole('menuitem',{name:'Workbook laporan lengkap',exact:true}).count(),0);
   console.log(role+' '+year+' headers, one export of all 14 filtered rows and permitted columns; Risk/age/filter/target passed.');
   if(role==='staff'){
     await page.setViewportSize({width:390,height:844});
     const mobile=await age.evaluate(el=>({width:el.clientWidth,scroll:el.scrollWidth,ring:el.querySelector('.collection-risk-ring').getBoundingClientRect().width,cards:[...el.querySelectorAll('.collection-risk-card')].map(c=>{const r=c.getBoundingClientRect();return {x:r.x,y:r.y}})}));
     assert.ok(mobile.scroll<=mobile.width+2,'Age card must not overflow at phone width');
     assert.ok(mobile.ring>=170,'Age donut remains readable on phone');
     assert.ok(mobile.cards.every((c,i)=>Math.abs(c.x-mobile.cards[0].x)<1&&(!i||c.y>mobile.cards[i-1].y)));
   }
   await page.close();
 }
 for(const role of ['admin','staff','scoped']){
   const page=await browser.newPage();let listCalls=0,reportCalls=0;
   const target={year:2027,amount:120000000,weights:[25,25,25,25]};
   await page.route('**/api/**',r=>{assert.equal(r.request().method(),'GET');const url=new URL(r.request().url());if(url.pathname.endsWith('/portfolio-periods'))return r.fulfill({json:[]});if(url.pathname.endsWith('/workspace/corporate-targets')){listCalls++;return r.fulfill({json:[target]});}if(url.pathname.endsWith('/portfolio-target')){reportCalls++;return r.fulfill({json:{target,period:{year:2027,month:Number(url.searchParams.get('month'))}}});}return r.fulfill({json:[]});});
   await page.goto(origin+'/__dashboard-test?role='+role);
   await page.getByRole('region',{name:'Portofolio tanpa snapshot'}).waitFor();
   const selector=page.getByRole('region',{name:'Target pendapatan korporat',exact:true});
   if(role==='admin'){
     await selector.getByLabel('Tahun target').selectOption('2027');
     await selector.getByLabel('Bulan target').selectOption('6');
     await selector.getByText('Target kumulatif s.d. Juni 2027',{exact:true}).locator('..').getByText('60',{exact:true}).waitFor();
     assert.equal(listCalls,1);assert.ok(reportCalls>=1);
   }else{
     assert.equal(await selector.count(),0);assert.equal(listCalls,0);assert.equal(reportCalls,0);
     assert.equal(await page.getByRole('region',{name:'Pembagian target',exact:true}).count(),0);
   }
   console.log(role+' empty-workbook access/target selector verified.');
   await page.close();
 }
}finally{await browser?.close();await server.close();}
