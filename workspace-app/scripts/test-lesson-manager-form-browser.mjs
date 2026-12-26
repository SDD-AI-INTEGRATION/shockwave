import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {createServer} from 'vite';
import {unzipSync,strFromU8} from 'fflate';
import ExcelJS from 'exceljs';
const require=createRequire(import.meta.url);
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const fixture='/@fs/'+resolve('scripts/fixtures/lesson-manager-form.tsx').replaceAll('\\','/');
const server=await createServer({mode:'self-hosted',cacheDir:'node_modules/.vite-ll-form',server:{host:'127.0.0.1',port:0,strictPort:true},plugins:[{name:'ll-form-fixture',configureServer(server){server.middlewares.use('/__ll-test',async(req,res)=>{res.setHeader('Content-Type','text/html');res.end(await server.transformIndexHtml('/__ll-test','<!doctype html><html><body><div id="root"></div><script type="module" src="'+fixture+'"></script></body></html>'));});}}]});
let browser;
try{
 await server.listen(); const origin='http://127.0.0.1:'+server.httpServer.address().port;
 browser=await chromium.launch({headless:true});const page=await browser.newPage({viewport:{width:1440,height:900}});
 const errors=[];page.on('pageerror',error=>errors.push(error.message));
 const projects=[{id:'qa-1',name:'QA Project',pm:'QA Manager'}];let saved;
 await page.route('**/api/**',async route=>{
   const url=new URL(route.request().url());
   if(url.pathname==='/api/lessons'&&route.request().method()==='GET')return route.fulfill({json:{projects,records:[]}});
   if(url.pathname.startsWith('/api/lessons/')&&route.request().method()==='PUT'){
     const payload=route.request().postDataJSON();saved=payload;
     return route.fulfill({json:{id:url.pathname.split('/').pop(),status:'DRAFT',version:1,data:payload.data,logo:'/brand/sdd.png',updatedAt:'2026-12-26T00:00:00.000Z',finalizedAt:null}});
   }
   if(route.request().method()==='GET')return route.fulfill({json:[]});
   return route.abort();
 });
 await page.goto(origin+'/__ll-test');
 await page.getByRole('heading',{name:'Informasi Dokumen',exact:true}).waitFor();
 const editor=page.locator('.document-editor-pane');
 assert.equal(await editor.getByRole('textbox',{name:'Tempat',exact:true}).count(),1);
 assert.equal(await editor.locator('#ll-projectName,#ll-preparedByName,#ll-projectManagerName').count(),0);
 assert.equal(await editor.locator('.signature-field').count(),1);
 assert.match(await editor.locator('.signature-field').innerText(),/Project Manager/);
 assert.equal(await editor.locator('.signature-field').getByText('Penyusun',{exact:true}).count(),0);
 await editor.locator('#ll-project').click();
 await page.getByRole('option',{name:'QA Project',exact:true}).click();
 await editor.getByLabel('Tempat',{exact:true}).fill('QA Jakarta');
 await editor.locator('.document-field-card').first().locator('select').selectOption('Manual');
 await editor.locator('#ll-number').fill('LL-QA-MANUAL');
 const paper=page.locator('.document-page-source article.lesson-paper');
 assert.match(await paper.textContent(),/QA Project/);assert.doesNotMatch(await paper.textContent(),/QA Author/);
 assert.match(await paper.textContent(),/QA Manager/);assert.match(await paper.textContent(),/QA Jakarta/);
 assert.equal(await paper.locator('.signature-preview > div').count(),1);
 assert.match(await paper.locator('.signature-preview').textContent(),/Project Manager/);
 assert.equal(await paper.locator('.signature-preview').getByText('Penyusun',{exact:true}).count(),0);
 const logo=editor.locator('.document-logo-card');
 const bytes=await page.evaluate(()=>{const canvas=document.createElement('canvas');canvas.width=100;canvas.height=50;const ctx=canvas.getContext('2d');ctx.fillStyle='#1367be';ctx.fillRect(0,0,100,50);return canvas.toDataURL('image/png').split(',')[1]});
 await logo.locator('input[type=file]').setInputFiles({name:'qa-logo.png',mimeType:'image/png',buffer:Buffer.from(bytes,'base64')});
 await page.waitForFunction(()=>window.qaLogoScope==='lesson-learned'&&window.qaLogo?.startsWith('data:image/webp'));
 await logo.getByRole('checkbox',{name:'Tampilkan Logo',exact:true}).check();
 await page.waitForFunction(()=>{const images=[...document.querySelectorAll('.document-page-source .paper-logo')];return images.length===2&&images.every(image=>image.getAttribute('src')?.startsWith('data:image/png;base64,')&&image.complete&&image.naturalWidth===100&&image.naturalHeight===50)});
 const renderedLogo=await page.locator('.document-page-source .paper-logo').first().evaluate(image=>{const canvas=document.createElement('canvas');canvas.width=image.naturalWidth;canvas.height=image.naturalHeight;const ctx=canvas.getContext('2d');ctx.drawImage(image,0,0);return Array.from(ctx.getImageData(50,25,1,1).data)});
 assert.ok(renderedLogo[0]<40&&renderedLogo[1]>85&&renderedLogo[2]>170&&renderedLogo[3]===255,'approved logo pixels survived safe PNG reconstruction');
 const previewToggle=page.locator('.document-toolbar').getByRole('checkbox',{name:'Tampilkan logo',exact:true});
 assert.equal(await previewToggle.isChecked(),true);await previewToggle.uncheck();assert.equal(await logo.getByRole('checkbox',{name:'Tampilkan Logo',exact:true}).isChecked(),false);
 await previewToggle.check();
 await page.getByRole('button',{name:'Simpan draf',exact:true}).click();
 await page.waitForFunction(()=>document.querySelector('.document-editor-footer-status')?.textContent?.includes('Draf tersimpan'));
 assert.equal(saved.data.signatureMode,'manager');assert.equal(saved.data.place,'QA Jakarta');assert.equal(saved.data.projectName,'QA Project');assert.equal(saved.data.projectManagerName,'QA Manager');assert.equal(saved.data.preparedByName,'QA Manager');assert.equal(saved.data.number,'LL-QA-MANUAL');
 await page.locator('[data-preview-page="1"] canvas').waitFor({state:'visible'});
 const uploaded=await page.evaluate(()=>window.qaLogo);
 const compact={...saved.data,categories:[{id:'a',name:'QA',items:[{id:'b',prompt:'QA prompt',answer:'YES'}]}]};
 const output=await page.evaluate(async({data,logo})=>window.buildLessonFiles(data,logo),{data:compact,logo:uploaded});
 const word=unzipSync(Uint8Array.from(output.word));
 const xml=strFromU8(word['word/document.xml']);
 assert.match(xml,/QA Jakarta/);assert.match(xml,/QA Manager/);assert.doesNotMatch(xml,/>Penyusun</);
 assert.ok(Object.keys(word).some(key=>key.startsWith('word/media/')&&word[key][0]===137),'Uploaded WebP converted into PNG media');
 const excel=new ExcelJS.Workbook();await excel.xlsx.load(Buffer.from(output.excel));
 const sheet=excel.getWorksheet('Description');let text='';sheet.eachRow(row=>{text+=row.values.join(' ')+String.fromCharCode(10)});
 assert.match(text,/QA Jakarta/);assert.match(text,/QA Manager/);assert.doesNotMatch(text,/Penyusun/);
 const historical={...compact,signatureMode:undefined,place:undefined,preparedByName:'Historical Author'};
 const old=await page.evaluate(async({data,logo})=>window.buildLessonFiles(data,logo),{data:historical,logo:uploaded});
 assert.match(strFromU8(unzipSync(Uint8Array.from(old.word))['word/document.xml']),/>Penyusun</);
 assert.match(strFromU8(unzipSync(Uint8Array.from(old.word))['word/document.xml']),/Historical Author/);
 const oldBook=new ExcelJS.Workbook();await oldBook.xlsx.load(Buffer.from(old.excel));let oldText='';oldBook.getWorksheet('Description').eachRow(row=>{oldText+=row.values.join(' ')});
 assert.match(oldText,/Penyusun/);
 async function infoGeometry(){
   const card=page.locator('.document-editor-pane .document-field-card').filter({has:page.getByRole('heading',{name:'Informasi Dokumen',exact:true})});
   await card.waitFor();
   return card.evaluate(card=>{
     const fieldset=card.querySelector('fieldset');
     const css=getComputedStyle(fieldset),base=fieldset.getBoundingClientRect();
     const labelMetrics=[...fieldset.children].map(el=>{const r=el.getBoundingClientRect();return {
       left:Math.round((r.left-base.left)/base.width*100),width:Math.round(r.width/base.width*100),
       top:Math.round(r.top-base.top),gridColumn:getComputedStyle(el).gridColumn,display:getComputedStyle(el).display,
     }});
     return {labels:labelMetrics,display:css.display,gap:css.gap,padding:getComputedStyle(card).padding,borderRadius:getComputedStyle(card).borderRadius};
   });
 }
 async function logoGeometry(){
   const card=page.locator('.document-editor-pane .document-logo-card');
   await card.waitFor();
   return card.evaluate(card=>{
     const box=card.querySelector('input[type=checkbox]'),control=card.querySelector('.document-logo-control'),label=card.querySelector('label.check');
     const c=getComputedStyle(card),f=getComputedStyle(control),l=getComputedStyle(label),b=box.getBoundingClientRect();
     const button=control.querySelector('.heading-actions');
     return {padding:c.padding,borderRadius:c.borderRadius,gap:c.gap,fieldMargin:f.marginTop,fieldPadding:f.padding,fieldGap:f.gap,labelGap:l.gap,labelDisplay:l.display,checkboxWidth:Math.round(b.width),checkboxHeight:Math.round(b.height),buttonGap:getComputedStyle(button).gap};
   });
 }
 await page.goto(origin+'/__ll-test');
 const lessonAuto=await infoGeometry();
 const lessonLogo=await logoGeometry();
 await page.locator('.document-editor-pane .assignment-fields select').selectOption('Manual');
 const lessonManual=await infoGeometry();
 assert.equal(lessonAuto.labels.length,3);assert.equal(lessonAuto.labels[2].width,100);
 assert.equal(lessonManual.labels.length,4);assert.equal(lessonManual.labels[2].width,100);assert.equal(lessonManual.labels[3].width,100);
 await page.screenshot({path:resolve(process.env.TEMP||'.','ll-batch10-manual.png')});
 await page.goto(origin+'/__ll-test?kind=assignment');
 const pmAuto=await infoGeometry();
 await page.locator('.document-editor-pane .assignment-fields').first().locator('select').selectOption('Manual');
 const pmManual=await infoGeometry();
 await page.screenshot({path:resolve(process.env.TEMP||'.','pm-batch10-manual.png')});
 assert.deepEqual(lessonAuto,pmAuto,'automatic document card layout matches actual PM');
 assert.deepEqual(lessonManual,pmManual,'manual document card layout matches actual PM');
 await page.goto(origin+'/__ll-test?kind=bast');
 const bastLogo=await logoGeometry();
 assert.deepEqual(lessonLogo,bastLogo,'LL logo card size, padding, checkbox and upload spacing match BAST');
 console.log('PM automatic/manual and BAST logo geometry exact comparison passed.');
 assert.deepEqual(errors,[]);
 console.log('LL real editor: one PM signer, project-derived metadata, manual numbering, synchronized scoped logo, place/date and new/legacy Word/Excel passed.');
}finally{await browser?.close();await server.close();}
