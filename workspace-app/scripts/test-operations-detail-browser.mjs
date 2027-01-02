import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {createServer} from 'vite';
const require=createRequire(import.meta.url);
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const fixture='/@fs/'+resolve('scripts/fixtures/operations-detail.tsx').replaceAll('\\','/');
const server=await createServer({mode:'self-hosted',cacheDir:'node_modules/.vite-operations-detail',server:{host:'127.0.0.1',port:0,strictPort:true},plugins:[{name:'operations-detail-fixture',configureServer(server){server.middlewares.use('/__operations-detail-test',async(req,res)=>{res.setHeader('Content-Type','text/html');res.end(await server.transformIndexHtml('/__operations-detail-test','<!doctype html><html><body><div id="root"></div><script type="module" src="'+fixture+'"></script></body></html>'));});}}]});
const values=Array(34).fill(null);values[2]='Synthetic operations project';values[4]='Synthetic customer';values[5]='Synthetic division';values[6]='IT Infrastructure';values[7]='Network';values[8]='2027-01-01';values[9]='2027-12-31';values[24]='Open';values[25]='Y';values[26]='LKP';values[27]='Synthetic sales';values[28]='Synthetic manager';values[30]='Hijau';values[31]='Previous workbook note';values[32]='Current workbook note';values[33]='Workbook contract note';
const record={version:1,period:{id:'qa-report',year:2027,month:3,revision:1,created_at:'2027-03-01T00:00:00Z'},row:{source_row:2,project_code:'QA-OPS-01',project_id:'qa-project',pm_unit:{name:'PM department',code:'PMO'},source_values:values,contract_amount:'12345678',actual_amount:'1000000',paid_through_cutoff:'1000000',monthly_amounts:['1234567','-1000','0',null,'1000000',null,null,null,null,null,null,null]}};
let browser;
try{
 await server.listen();const origin='http://127.0.0.1:'+server.httpServer.address().port;
 browser=await chromium.launch({headless:true});
 for(const role of ['finance','assigned','denied','drawer','assigned-edit','direct-edit']){
   const page=await browser.newPage({viewport:{width:1440,height:900}});let calls=0,scopedCalls=0;
   await page.route('**/api/**',r=>{assert.equal(r.request().method(),'GET');if(r.request().url().endsWith('/projects/qa-project/operations-edit-detail')){scopedCalls++;return r.fulfill({json:{value:'12345678',billing:'Scoped billing',notes:'Scoped contract notes',weeklyNotes:{lastWeek:'Scoped last week',currentWeek:'Scoped current week'}}});}assert.ok(r.request().url().endsWith('/projects/qa-project/portfolio-detail'));calls++;return r.fulfill({json:record});});
   await page.goto(origin+'/__operations-detail-test?role='+role);
   if(role==='assigned-edit'||role==='direct-edit'){
     if(role==='assigned-edit'){
       const edit=page.getByRole('button',{name:'Ubah detail',exact:true});await edit.waitFor();
       await page.getByText('Scoped billing',{exact:true}).waitFor();await edit.click();
     }else{
       const editModal=page.getByRole('dialog',{name:'Ubah detail proyek',exact:true});await editModal.waitFor();await editModal.locator('input[name="periodContract"]').waitFor();
       assert.equal(await page.getByRole('button',{name:'Ubah detail',exact:true}).count(),0);
       const stat=editModal.getByRole('listbox',{name:'Stat Opr',exact:true});await editModal.locator('select[name="status"]' ).click();await stat.getByRole('option',{name:'Closed',exact:true}).click();assert.equal(await editModal.locator('select[name="status"]').inputValue(),'Selesai');await editModal.locator('select[name="status"]' ).click();await stat.getByRole('option',{name:'Open',exact:true}).click();assert.equal(await editModal.locator('select[name="status"]').inputValue(),'Aktif');
       await editModal.getByLabel('Stat Proy',{exact:true}).selectOption('Close');assert.equal(await editModal.locator('select[name="reportStatus"]').inputValue(),'Close');assert.equal(await editModal.locator('select[name="status"]').inputValue(),'Aktif','Stat Proy edit does not change Stat Opr');
       const pair=await editModal.locator('.project-status-pair').evaluate(el=>[...el.children].map(child=>child.getBoundingClientRect().toJSON()));assert.equal(pair.length,2);assert.ok(Math.abs(pair[0].y-pair[1].y)<2&&pair[0].x<pair[1].x,'Stat Proy and Stat Opr adjacent on desktop');
       const box=await editModal.boundingBox();assert.ok(box.width>=1000&&Math.abs(box.x+box.width/2-720)<5,'Wide centered direct modal');
       await page.setViewportSize({width:400,height:900});const mobile=await editModal.boundingBox();assert.ok(mobile.width<=400&&mobile.x>=0);
     }
     assert.equal(await page.getByText('Conclusion',{exact:true}).count(),0);await page.getByText('Usia Proyek',{exact:true}).waitFor();
     await page.locator('select[name="risk"]').selectOption('Perlu Atensi');assert.equal(await page.locator('select[name="risk"]').inputValue(),'Perlu Atensi');
     assert.equal(await page.locator('input[name="periodContract"]').inputValue(),'12345678');
     assert.equal(await page.locator('input[name="invoice-0"]').inputValue(),'1234567');
     assert.equal(await page.locator('textarea[name="currentWeek"]').inputValue(),'Scoped current week');
     await page.locator('input[name="invoice-0"]').fill('2500000');
     assert.equal(await page.locator('input[name="invoice-0"]').inputValue(),'2500000');
     assert.equal(scopedCalls,1);assert.equal(calls,1);
     await page.close();continue;
   }
   if(role==='drawer'){
     await page.getByText('Unit PM (master saat ini)',{exact:true}).waitFor();
     const invoice=page.locator('details.monthly-invoice');await invoice.waitFor();
     assert.equal(await invoice.getAttribute('open'),'');
     await invoice.locator('summary').click();
     assert.equal(await invoice.getAttribute('open'),null);
     assert.equal(calls,0);await page.close();continue;
   }
   await page.getByRole('heading',{name:'Synthetic operations project',exact:true}).waitFor();
   assert.equal(await page.getByText('Stat Opr',{exact:true}).locator('..').locator('dd').innerText(),'Open');
   if(role==='denied'){
     assert.equal(calls,0);assert.equal(await page.getByRole('region',{name:'Keuangan 2027'}).count(),0);assert.equal(await page.getByRole('button',{name:/^Ubah detail/}).count(),0);await page.close();continue;
   }
   const grid=page.locator('.ops-workbook-grid');
   await grid.waitFor();assert.equal(calls,1);
   assert.equal(await page.getByText('Stat Proy',{exact:true}).locator('..').locator('dd').innerText(),'Aktif');
   assert.equal(await grid.getByText('Department Project Manager',{exact:true}).count(),0,'Identity details are not repeated in the snapshot section');
   assert.equal(await grid.getByText('Informasi workbook',{exact:true}).count(),0);
   assert.equal(await page.getByText('Usia Proyek',{exact:true}).count(),1);
   for(const note of ['Previous workbook note','Current workbook note','Workbook contract note'])await grid.getByText(note,{exact:true}).waitFor();
   const invoice=page.getByRole('table',{name:'Rincian invoice bulanan 2027',exact:true});
   await invoice.waitFor({state:'visible'});assert.equal(await invoice.locator('tbody tr').count(),12);
   assert.equal(await invoice.locator('tbody tr').last().isVisible(),true);
   assert.equal(await grid.locator('details, .ops-fold').count(),0,'Operations detail must not use any accordion');
   assert.equal(await page.locator('.ops-project-identity.panel').count(),1,'A single outer panel contains the entire detail');
   const groups=await grid.locator('.project-facts,.ops-monthly-invoice').evaluateAll(nodes=>nodes.map(el=>{const css=getComputedStyle(el);return {top:css.borderTopWidth,right:css.borderRightWidth,bottom:css.borderBottomWidth,left:css.borderLeftWidth,shadow:css.boxShadow,background:css.backgroundColor}}));
   assert.ok(groups.length>=3);for(const group of groups)assert.deepEqual(group,{top:'0px',right:'0px',bottom:'0px',left:'0px',shadow:'none',background:'rgba(0, 0, 0, 0)'});
   const finance=page.getByRole('region',{name:'Keuangan 2027',exact:true});
   assert.equal(await finance.getByText('Kontrak porsi 2027',{exact:true}).locator('..').locator('dd').innerText(),'12,35');
   assert.equal(await invoice.getByRole('row',{name:/^Januari /}).locator('td').innerText(),'1,23');
   const feb=invoice.getByRole('row',{name:/^Februari /}).locator('td');assert.match(await feb.innerText(),/\u2248 0/);assert.match(await feb.locator('[title]').getAttribute('title'),/1\.000/);
   assert.ok(!/\bRp\b|\bjuta\b/i.test(await grid.innerText()),'Operations should not show Rp/juta in financial values');
   for(const [width,expected] of [[1440,2],[900,2],[400,1]]){
     await page.setViewportSize({width,height:900});
     assert.equal(await grid.evaluate(el=>getComputedStyle(el).gridTemplateColumns.split(' ').length),expected);
     assert.ok(await grid.evaluate(el=>el.scrollWidth<=el.clientWidth+1),width+' layout overflows');
     const inv=await invoice.boundingBox(),fin=await finance.boundingBox(),outer=await grid.boundingBox();
     assert.ok(Math.abs(inv.x-fin.x)<2&&Math.abs(inv.width-fin.width)<2,'Invoice aligns with Keuangan');assert.ok(inv.y>fin.y+fin.height,'Invoice directly below Keuangan');
     assert.ok(expected===2?inv.x>outer.x+outer.width/3:Math.abs(inv.x-outer.x)<2,'Invoice uses right column on desktop and full column on mobile');
     assert.equal(await invoice.locator('tbody tr').last().isVisible(),true);
   }
   assert.equal(await page.getByRole('button',{name:'Identitas proyek',exact:true}).count(),0);const dialog=page.locator('.ops-identity-inline');await dialog.waitFor();
   await dialog.getByText('Department Project Manager',{exact:true}).waitFor();
   await dialog.getByText('12.345.678',{exact:true}).waitFor();
   await dialog.getByText(role==='assigned'?'Scoped last week':'Last native note',{exact:true}).waitFor();
   assert.ok(!/\bRp\b|\bjuta\b/i.test(await dialog.innerText()));
   await page.getByRole('button',{name:'Ubah detail dan invoice',exact:true}).click();
   assert.equal(await page.evaluate(()=>window.qaEdited),1);
   console.log(role+' Operations detail responsive 2/2/1 columns, all 12 visible months, notes/identity, number scale and edit behavior passed.');
   await page.close();
 }
 console.log('Denied role did not request workbook; Dashboard drawer preserved original heading and collapsible invoice.');
}finally{await browser?.close();await server.close();}
