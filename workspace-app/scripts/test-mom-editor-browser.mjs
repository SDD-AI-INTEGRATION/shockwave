import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve,join} from 'node:path';
import {mkdir,writeFile,readFile} from 'node:fs/promises';
import {createServer} from 'vite';
const require=createRequire(import.meta.url);
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const fixture='/@fs/'+resolve('scripts/fixtures/mom-editor.tsx').replaceAll('\\','/');
const server=await createServer({mode:'self-hosted',server:{host:'127.0.0.1',port:18172,strictPort:false,hmr:false},plugins:[{name:'mom-test-page',configureServer(server){server.middlewares.use('/__mom-test',async(req,res)=>{res.setHeader('Content-Type','text/html');res.end(await server.transformIndexHtml('/__mom-test','<!doctype html><html><body><div id="root"></div><script type="module" src="'+fixture+'"></script></body></html>'));});}}]});
let browser;
try{
  await server.listen();
  const origin='http://127.0.0.1:'+server.httpServer.address().port;
  browser=await chromium.launch({headless:true});
  const page=await browser.newPage({viewport:{width:1440,height:950}});
  const writes=[],records=new Map(),errors=[];
  page.on('pageerror',err=>errors.push(err.message));
  await page.route('**/api/**',async route=>{
    const request=route.request(),url=new URL(request.url());
    if(['/api/v1/documents/assignment','/api/v1/document-directory'].includes(url.pathname)&&request.method()==='GET')return route.fulfill({json:[]});
    if(url.pathname==='/api/v1/documents/mom'&&request.method()==='GET')return route.fulfill({json:[...records.values()]});
    if(url.pathname.startsWith('/api/v1/documents/mom/')&&request.method()==='GET'){const record=records.get(url.pathname.split('/').at(-1));return record?route.fulfill({json:record}):route.fulfill({status:404,json:{message:'Synthetic record not found'}});}
    if(url.pathname.startsWith('/api/v1/documents/mom/')&&request.method()==='PUT'){
      const payload=request.postDataJSON();writes.push(structuredClone(payload));
      const id=url.pathname.split('/').at(-1);
      const saved={id,version:payload.version+1,updated:new Date().toISOString(),data:{...payload.data,fields:{...payload.data.fields,...(payload.publish?{issued:'true'}:{})}}};
      records.set(id,saved);return route.fulfill({json:saved});
    }
    return route.fulfill({status:404,json:{message:'Synthetic fixture no endpoint'}});
  });
  async function identityGeometry(){
    const section=page.locator('.document-editor-pane section').filter({has:page.getByRole('heading',{name:'Informasi Dokumen',exact:true})});
    await section.waitFor();
    return section.locator('fieldset').evaluate(fieldset=>{
      const rect=fieldset.getBoundingClientRect();
      return [...fieldset.children].map(child=>{
        const box=child.getBoundingClientRect();
        return {width:Math.round(box.width),top:Math.round(box.top-rect.top),span:getComputedStyle(child).gridColumnStart};
      });
    });
  }
  async function mode(next){
    const section=page.locator('.document-editor-pane section').filter({has:page.getByRole('heading',{name:'Informasi Dokumen',exact:true})});
    await section.locator('select').click();
    await page.getByRole('combobox',{name:'Cari penomoran'}).fill(next);
    await page.getByRole('listbox',{name:'Penomoran'}).getByRole('option',{name:next,exact:true}).click();
  }
  await page.goto(origin+'/__mom-test?kind=assignment');
  const pmAuto=await identityGeometry();
  await mode('Manual');
  const pmManual=await identityGeometry();
  await page.goto(origin+'/__mom-test');
  await page.getByRole('heading',{name:'Notulen Rapat',exact:true,level:1}).waitFor();
  const momAuto=await identityGeometry();
  assert.deepEqual(momAuto,pmAuto,'MOM automatic identity grid matches PM');
  await mode('Manual');
  const momManual=await identityGeometry();
  assert.deepEqual(momManual,pmManual,'MOM manual identity grid matches PM');
  assert.equal(momManual.length,4);
  assert.ok(momManual[2].width>momManual[0].width*1.8&&momManual[3].width===momManual[2].width);
  await mode('Otomatis');
  const photoCard=page.locator('.mom-editor-section').filter({has:page.getByRole('heading',{name:'Lampiran foto',exact:true})});
  assert.equal(await photoCard.locator('select').inputValue(),'2');
  assert.equal(await photoCard.locator('select').evaluate(el=>getComputedStyle(el.closest('label')).gridColumnStart),'1');
  await page.locator('.document-editor-pane').getByRole('heading',{name:'Tujuan Rapat',exact:true}).waitFor();
  const editor=page.locator('.document-editor-pane'),paper=page.locator('.document-page-source article');
  const card=editor.locator('section').filter({has:page.getByRole('heading',{name:'Informasi Dokumen',exact:true})});
  await card.waitFor({state:'visible'});
  for(const [width,height] of [[1440,950],[900,650]]){
    await page.setViewportSize({width,height});
    await page.locator('.document-workspace[data-compact=false]').waitFor();
    const geometry=await page.evaluate(()=>{
      const card=document.getElementById('mom-editor-title')?.closest('section');
      const stage=document.querySelector('.document-preview');
      return {cardTop:card.getBoundingClientRect().top,previewTop:stage.getBoundingClientRect().top,margin:getComputedStyle(document.querySelector('.mom-sections')).marginBlockStart};
    });
    assert.ok(Math.abs(geometry.cardTop-geometry.previewTop)<=2,'MOM first card alignment at '+width+': '+JSON.stringify(geometry));
  }
  await page.setViewportSize({width:1440,height:950});
  const headings=await card.locator('label').allTextContents();
  assert.ok(headings.join('|').indexOf('Penomoran')<headings.join('|').indexOf('Tempat'));
  assert.ok(headings.join('|').indexOf('Tempat')<headings.join('|').indexOf('Tanggal rapat'));
  assert.equal(await card.getByText('Nomor notulen',{exact:true}).count(),0);
  await card.locator('select').click();
  await page.getByRole('combobox',{name:'Cari penomoran'}).fill('Manual');
  await page.getByRole('listbox',{name:'Penomoran'}).getByRole('option',{name:'Manual',exact:true}).click();
  await card.getByPlaceholder('NTLN/241126/PMO/2026').fill('QA-MOM-123');
  await card.getByPlaceholder('Jakarta',{exact:true}).fill('Bandung');
  await card.getByRole('textbox',{name:'Tanggal rapat'}).fill('15/06/2027');
  await card.getByRole('textbox',{name:'Tanggal rapat'}).blur();
  await editor.getByPlaceholder('Tinjauan progres proyek mingguan').fill('QA general meeting purpose');
  await editor.getByPlaceholder('Tim PMO dan tim operasi').fill('QA internal group');
  await editor.getByPlaceholder('PT Contoh Dokumen 01').fill('Actual meeting customer');
  await editor.getByPlaceholder('Ruang Rapat Melati, Lantai 3').fill('Room QA');
  await editor.getByPlaceholder('https://meet.example.com/tinjauan-proyek').fill('https://example.test/meeting');
  await paper.getByText('Rapat Umum / Tidak terkait proyek',{exact:true}).waitFor({state:'attached'});
  for(const v of ['QA-MOM-123','Bandung','QA general meeting purpose','QA internal group','Actual meeting customer','Room QA','https://example.test/meeting'])
    assert.ok((await paper.innerText()).includes(v),v+' missing from preview');
  assert.equal(await editor.getByText('Nama perusahaan',{exact:true}).count(),0);
  assert.equal(await paper.locator('.mom-modern-revision').count(),1,'Short draft uses the modern revision section');
  assert.equal(await paper.locator('.mom-modern-signatures').count(),1,'Short draft retains its signing block');
  assert.equal(await paper.locator('.mom-modern-signatures .paper-signature-space').count(),2);
  await page.waitForFunction(()=>document.querySelectorAll('[data-preview-page]').length>0&&!document.querySelector('.document-pagination')?.matches('[aria-busy=true]'));
  assert.ok(await page.locator('[data-preview-page]').count()<=3,'Small meeting fits a sensible page count');
  await page.waitForTimeout(1800);
  assert.equal(writes.length,0,'Typing does not autosave');
  await page.getByRole('button',{name:'Synthetic navigation'}).click();
  const warning=page.getByRole('dialog',{name:'Buang perubahan'});
  await warning.waitFor();
  await warning.getByRole('button',{name:'Lanjutkan edit'}).click();
  assert.equal(await editor.getByPlaceholder('Tinjauan progres proyek mingguan').inputValue(),'QA general meeting purpose');
  await page.getByRole('button',{name:'Notulen Rapat Baru'}).click();
  await warning.waitFor();
  await warning.getByRole('button',{name:'Lanjutkan edit'}).click();
  assert.equal(writes.length,0,'Cancelling navigation does not save');
  await editor.getByRole('button',{name:'Simpan Draf',exact:true}).click();
  await page.waitForFunction(()=>document.querySelector('.document-top')?.textContent.includes('Tersimpan'));
  assert.equal(writes.length,1);
  assert.equal(writes.at(-1).data.projectId,'');
  const picker=editor.getByRole('button',{name:/Proyek terkait:/});
  await picker.click();
  const search=page.getByRole('combobox',{name:'Cari proyek terkait'});
  await search.fill('Historical');
  assert.equal(await page.getByRole('listbox',{name:'Proyek terkait'}).getByRole('option').count(),0,'Inactive project not offered');
  await search.fill('Synthetic authorized');
  await page.getByRole('listbox',{name:'Proyek terkait'}).getByRole('option',{name:/QA-01.*Synthetic authorized/}).click();
  await paper.getByText('Synthetic authorized',{exact:true}).waitFor({state:'attached'});
  assert.ok((await paper.innerText()).includes('QA-01'));
  assert.ok((await paper.innerText()).includes('Synthetic project customer'));
  assert.ok((await paper.innerText()).includes('Actual meeting customer'),'Project selection must not overwrite meeting parties');
  await page.waitForTimeout(1800);
  assert.equal(writes.length,1);
  await editor.getByRole('button',{name:'Simpan Draf',exact:true}).click();
  await page.waitForFunction(()=>document.querySelector('.document-top')?.textContent.includes('Tersimpan'));
  assert.equal(writes.length,2);
  assert.equal(writes.at(-1).data.projectId,'00000000-0000-4000-8000-000000000001');
  assert.equal(writes.at(-1).data.fields.projectName,'Synthetic authorized');
  assert.equal(writes.at(-1).data.fields.projectNo,'QA-01');
  assert.equal(writes.at(-1).data.fields.projectCustomer,'Synthetic project customer');
  assert.equal(writes.at(-1).data.fields.customer,'Actual meeting customer');
  assert.equal(writes.at(-1).data.fields.number,'QA-MOM-123');
  assert.equal(writes.at(-1).data.fields.date,'2027-06-15');
  assert.equal(await picker.isEnabled(),false,'Persisted linked MOM cannot change project');
  await page.locator('[data-preview-page="1"] canvas').waitFor({state:'visible'});
  await editor.getByPlaceholder('Tinjauan progres proyek mingguan').fill('Unsaved text to discard');
  await page.getByRole('button',{name:'Notulen Rapat Baru'}).click();
  await warning.waitFor();
  await warning.getByRole('button',{name:'Buang perubahan',exact:true}).click();
  assert.equal(await editor.getByPlaceholder('Tinjauan progres proyek mingguan').inputValue(),'');
  assert.equal(writes.length,2,'Discard does not save');
  await page.getByRole('button',{name:/Arsip dokumen/}).click();
  await page.getByRole('dialog',{name:'Arsip dokumen'}).getByRole('button',{name:/Synthetic authorized/}).click();
  await page.waitForFunction(()=>document.querySelector('[placeholder="Tinjauan progres proyek mingguan"]')?.value==='QA general meeting purpose');
  assert.equal(await editor.getByPlaceholder('Tinjauan progres proyek mingguan').inputValue(),'QA general meeting purpose');
  assert.equal(writes.length,2,'Opening saved history does not save');
  // Fully populated historical draft: every meaningful existing input field,
  // including multi-page discussion, follow-ups, optional images and metadata.
  const identity='00000000-0000-4000-8000-000000000009';
  const images=await page.evaluate(()=>['#cc6600','#008080','#2456ac','#8a327e'].map((color,i)=>{
    const c=document.createElement('canvas');c.width=320;c.height=120;
    const ctx=c.getContext('2d');ctx.fillStyle=color;ctx.fillRect(0,0,c.width,c.height);
    ctx.font='bold 30px Arial';ctx.fillStyle='#ffffff';ctx.fillText('QA image '+(i+1),30,70);return c.toDataURL('image/png');
  }));
  const paragraphs=Array.from({length:30},(_,i)=>'- DISCUSSION-'+String(i+1).padStart(2,'0')+' Synthetic discussion point with an outcome, responsibility and next step.').join('\n');
  const fullFields={
    numberMode:'Manual',number:'FULL-MOM-001',place:'QA signing city',date:'2027-06-20',projectName:'Synthetic authorized',projectNo:'QA-01',projectCustomer:'Synthetic project customer',
    purpose:'PURPOSE-MARKER: QA meeting objectives',start:'08:15',end:'11:45',location:'ROOM-MARKER',online:'https://example.test/online-marker',
    internal:'INTERNAL-TEAM-MARKER',customer:'CUSTOMER-TEAM-MARKER',attendeesInternal:'INTERNAL-PERSON-ONE\nINTERNAL-PERSON-TWO\ninternal-person-one',
    attendeesCustomer:'CUSTOMER-PERSON-ONE',attendees:'LEGACY-UNCLASSIFIED-PERSON',columns:'2',previous:'<h3>Previous decisions</h3><ul><li>PREVIOUS-MARKER</li></ul><script>window.__unsafeMom=true</script>',
    result:'# Discussion heading\n'+paragraphs+'\n> Decision heading\nFINAL-DISCUSSION-MARKER',
    revisionDate:'2027-06-25',revisionMode:'Tampilkan',revisionNote:'REVISION-NOTE-MARKER',
    closing:'CLOSING-MARKER',signDate:'2027-06-21',writer:'WRITER-NAME-MARKER',writerTitle:'WRITER-TITLE-MARKER',
    manager:'MANAGER-NAME-MARKER',managerTitle:'MANAGER-TITLE-MARKER',approval:'Tampilkan',approvalLabel:'APPROVAL-HEADING-MARKER',
    approver1:'APPROVER-ONE-MARKER',approver2:'APPROVER-TWO-MARKER',address:'ADDRESS-MARKER',contact:'CONTACT-MARKER',
    letterhead:'LEGACY-COMPANY-HEADER-DO-NOT-SHOW'
  };
  const fullData={...writes.at(-1).data,fields:fullFields,photos:images.slice(0,3),signatures:{writer:images[3],approver1:images[3]},followups:[
    {id:'qa-follow-1',side:'Internal',note:'ACTION-ONE-MARKER',pic:'PIC-ONE-MARKER',due:'2027-06-30'},
    {id:'qa-follow-2',side:'Pelanggan',note:'ACTION-TWO-MARKER',pic:'PIC-TWO-MARKER',due:'2027-07-01'}
  ]};
  records.set(identity,{id:identity,version:1,updated:new Date().toISOString(),data:fullData});
  await page.reload();
  await editor.getByRole('heading',{name:'Informasi Dokumen',exact:true}).waitFor();
  await page.getByRole('button',{name:/Arsip dokumen/}).click();
  await page.getByRole('button',{name:/Synthetic authorized/}).last().click();
  await paper.getByText('FULL-MOM-001',{exact:true}).waitFor({state:'attached'});
  const approvalCard=editor.locator('.mom-editor-section').filter({has:page.getByRole('heading',{name:'Persetujuan pelanggan',exact:true})});
  const entries=approvalCard.locator('section.row-editor');
  assert.equal(await entries.count(),1,'Legacy approval preserved as one block');
  assert.equal(await entries.first().getByRole('textbox',{name:'Penyetuju pelanggan 1',exact:true}).inputValue(),fullFields.approver1);
  // Add independent approvals, then remove one middle item. Its name and
  // signature must disappear without affecting the surviving entries.
  for(let index=2;index<=4;index++){
    await approvalCard.getByRole('button',{name:'Tambah Persetujuan Pelanggan'}).click();
    const entry=entries.nth(index-1);
    await entry.getByRole('textbox',{name:'Label persetujuan',exact:true}).fill('APPROVAL-' + index + '-MARKER');
    await entry.getByRole('textbox',{name:'Penyetuju pelanggan 1',exact:true}).fill('CUSTOMER-'+index+'-ONE-MARKER');
    await entry.getByRole('textbox',{name:'Penyetuju pelanggan 2',exact:true}).fill('CUSTOMER-'+index+'-TWO-MARKER');
  }
  const png={name:'qa-signature.png',mimeType:'image/png',buffer:Buffer.from(images[3].split(',')[1],'base64')};
  await entries.nth(1).locator('input[type=file]').first().setInputFiles(png);
  await entries.nth(1).locator('.signature-field>img').waitFor({state:'visible'});
  await entries.nth(3).locator('input[type=file]').last().setInputFiles(png);
  await entries.nth(3).locator('.signature-field>img').waitFor({state:'visible'});
  await entries.nth(1).getByRole('button',{name:'Hapus persetujuan pelanggan 2'}).click();
  assert.equal(await entries.count(),3);
  assert.equal(await entries.last().getByRole('textbox',{name:'Penyetuju pelanggan 2',exact:true}).inputValue(),'CUSTOMER-4-TWO-MARKER');
  assert.equal(await entries.last().locator('.signature-field>img').count(),1);
  const complete=await paper.textContent();
  for(const marker of ['APPROVAL-3-MARKER','APPROVAL-4-MARKER','CUSTOMER-3-ONE-MARKER','CUSTOMER-3-TWO-MARKER','CUSTOMER-4-ONE-MARKER','CUSTOMER-4-TWO-MARKER'])assert.ok(complete.includes(marker),marker+' missing');
  for(const removed of ['APPROVAL-2-MARKER','CUSTOMER-2-ONE-MARKER','CUSTOMER-2-TWO-MARKER','ADDRESS-MARKER','CONTACT-MARKER','Tanggal penutup'])assert.ok(!complete.includes(removed),removed+' should not appear');
  const closing=paper.locator('.mom-modern-closing');
  assert.ok((await closing.textContent()).includes('CLOSING-MARKER'));
  assert.equal(await closing.locator('h3').count(),0,'Modern closing reads as prose, not a headline');
  const revision=paper.locator('.mom-modern-revision');
  assert.equal(await revision.locator('dl,table').count(),0,'Compact revision has no facts table');
  assert.ok((await revision.textContent()).includes('REVISION-NOTE-MARKER'));
  assert.equal(await paper.locator('.mom-modern-signatures').count(),4);
  const signatureGeometry=await paper.locator('.mom-modern-signatures').first().evaluate(group=>({
    align:getComputedStyle(group).textAlign,
    reserved:getComputedStyle(group.querySelector('.paper-signature-space')).height,
    center:getComputedStyle(group.querySelector('.paper-signature-space')).justifyContent,
  }));
  assert.equal(signatureGeometry.align,'center');
  assert.equal(signatureGeometry.center,'center');
  assert.ok(parseFloat(signatureGeometry.reserved)>90,'Signature room remains 24mm');
  const signing=paper.locator('.paper-section').filter({has:page.getByRole('heading',{name:'Penandatanganan',exact:true})});
  assert.ok(!(await signing.textContent()).includes('CLOSING-MARKER'));
  for(const marker of ['FULL-MOM-001','QA signing city','Synthetic authorized','QA-01','Synthetic project customer','PURPOSE-MARKER','08:15','11:45','ROOM-MARKER','online-marker','INTERNAL-TEAM-MARKER','CUSTOMER-TEAM-MARKER','INTERNAL-PERSON-TWO','CUSTOMER-PERSON-ONE','LEGACY-UNCLASSIFIED-PERSON','PREVIOUS-MARKER','FINAL-DISCUSSION-MARKER','ACTION-ONE-MARKER','ACTION-TWO-MARKER','PIC-ONE-MARKER','PIC-TWO-MARKER','REVISION-NOTE-MARKER','CLOSING-MARKER','WRITER-NAME-MARKER','WRITER-TITLE-MARKER','MANAGER-NAME-MARKER','MANAGER-TITLE-MARKER','APPROVAL-HEADING-MARKER','APPROVER-ONE-MARKER','APPROVER-TWO-MARKER'])assert.ok(complete.includes(marker),marker+' missing');
  for(let i=1;i<=30;i++)assert.ok(complete.includes('DISCUSSION-'+String(i).padStart(2,'0')));
  for(const marker of ['WRITER-NAME-MARKER','MANAGER-NAME-MARKER','APPROVER-ONE-MARKER','APPROVER-TWO-MARKER'])assert.equal(complete.split(marker).length,2,marker+' duplicated');
  assert.equal(complete.toLowerCase().split('internal-person-one').length,2,'Repeated participant within group is rendered once');
  assert.ok(!complete.includes(fullFields.letterhead));
  assert.equal(await paper.locator('.paper-photos img').count(),3);
  assert.equal(await paper.locator('.paper-photos').count(),2);
  assert.equal(await paper.locator('.signature-preview img').count(),3);
  assert.equal(await paper.locator('.paper-signature-space').count(),8);
  assert.equal(await editor.getByPlaceholder('NTLN/241126/PMO/2026').inputValue(),fullFields.number);
  assert.equal(await editor.getByPlaceholder('Alamat Demo 01, Jakarta').count(),0);
  assert.equal(await editor.getByPlaceholder('pmo@example.com').count(),0);
  assert.equal(await editor.getByRole('textbox',{name:'Tanggal penutup',exact:true}).count(),0);
  await page.waitForTimeout(1000);
  const pages=page.locator('[data-preview-page]');
  await page.waitForFunction(()=>document.querySelectorAll('[data-preview-page]').length>=3&&!document.querySelector('.document-pagination')?.matches('[aria-busy=true]'));
  const pageCount=await pages.count();
  const qaDir=process.env.MOM_QA_DIR;
  if(qaDir)await mkdir(qaDir,{recursive:true});
  for(let index=0; index<pageCount; index++){
    if(index>0)await page.getByRole('button',{name:'Halaman berikutnya'}).click();
    const canvas=pages.nth(index).locator('canvas');
    await canvas.waitFor({state:'attached'});
    await canvas.evaluate(el=>new Promise(resolve=>{
      const tick=()=>el.width>600?resolve():setTimeout(tick,50);tick();
    }));
    const png=await canvas.evaluate(el=>el.toDataURL('image/png').split(',')[1]);
    assert.ok(png.length>5000,'PDF raster page '+(index+1)+' rendered');
    if(qaDir)await writeFile(join(qaDir,'page-'+(index+1)+'.png'),Buffer.from(png,'base64'));
  }
  await page.getByRole('button',{name:'Unduh',exact:true}).click();
  const downloadPromise=page.waitForEvent('download');
  await page.getByText('PDF (.pdf)',{exact:true}).click();
  const downloaded=await downloadPromise;
  const bytes=await readFile(await downloaded.path());
  assert.ok(bytes.subarray(0,5).toString()==='%PDF-');
  if(qaDir)await downloaded.saveAs(join(qaDir,'full-mom.pdf'));
  await page.getByRole('button',{name:'Unduh',exact:true}).click();
  const wordPromise=page.waitForEvent('download');
  await page.getByText('Word (.docx)',{exact:true}).click();
  const word=await wordPromise;
  const {unzipSync,strFromU8}=createRequire(new URL('../../self-hosted/package.json',import.meta.url))('fflate');
  const wordXml=strFromU8(unzipSync(new Uint8Array(await readFile(await word.path())))['word/document.xml']);
  for(const marker of ['APPROVER-ONE-MARKER','APPROVER-TWO-MARKER','APPROVAL-3-MARKER','CUSTOMER-3-ONE-MARKER','CUSTOMER-3-TWO-MARKER','APPROVAL-4-MARKER','CUSTOMER-4-ONE-MARKER','CUSTOMER-4-TWO-MARKER'])assert.ok(wordXml.includes(marker),marker+' missing from Word');
  for(const removed of ['APPROVAL-2-MARKER','ADDRESS-MARKER','CONTACT-MARKER','Tanggal penutup'])assert.ok(!wordXml.includes(removed),removed+' should not appear in Word');
  assert.ok(wordXml.includes('CLOSING-MARKER')&&wordXml.includes('REVISION-NOTE-MARKER'));
  assert.ok(wordXml.includes('w:cantSplit')&&wordXml.includes('w:val="center"'),'Word includes centered formal signature groups');
  assert.ok(wordXml.includes('w:val="none"'),'Word signature table has no heavy grid');
  console.log('Fully populated MOM: '+pageCount+' actual PDF canvas pages + PDF and Word downloads passed');
  const prior=editor.getByRole('textbox',{name:'Hasil Rapat Sebelumnya',exact:true});
  const current=editor.getByRole('textbox',{name:'Hasil Rapat Saat Ini',exact:true});
  assert.equal(await prior.evaluate(el=>el.tagName),'TEXTAREA');
  assert.equal(await current.evaluate(el=>el.tagName),'TEXTAREA');
  assert.ok((await prior.inputValue()).includes('Previous decisions'));
  assert.ok((await prior.inputValue()).includes('PREVIOUS-MARKER'));
  assert.ok(!(await prior.inputValue()).includes('<h3>'));
  assert.ok((await current.inputValue()).includes('DISCUSSION-30'));
  assert.ok(!(await current.inputValue()).includes('# Discussion heading'));
  assert.equal(await page.locator('.mom-visual-input,.mom-format,[contenteditable=true]').count(),0);
  assert.equal(await page.evaluate(()=>window.__unsafeMom),undefined);
  const plainText='# Literal marker, not a heading\nPlain second line\n- Literal hyphen';
  await current.fill(plainText);
  await page.waitForTimeout(1800);
  assert.equal(writes.length,2,'Editing historical draft does not autosave');
  await editor.getByRole('button',{name:'Simpan Draf',exact:true}).click();
  await page.waitForFunction(()=>document.querySelector('.document-top')?.textContent.includes('Tersimpan'));
  assert.equal(writes.length,3);
  const approvals=writes.at(-1).data.customerApprovals;
  assert.equal(approvals.length,3);
  assert.deepEqual(approvals.map(row=>row.label),['APPROVAL-HEADING-MARKER','APPROVAL-3-MARKER','APPROVAL-4-MARKER']);
  assert.equal(approvals[0].id,'legacy');
  assert.equal(writes.at(-1).data.signatures.approver1,images[3]);
  assert.ok(writes.at(-1).data.signatures['customerApproval:'+approvals[2].id+':2']);
  assert.equal(Object.keys(writes.at(-1).data.signatures).filter(key=>key.startsWith('customerApproval:')).length,1);
  assert.equal(writes.at(-1).data.fields.address,fullFields.address,'Hidden old footer remains stored');
  assert.equal(writes.at(-1).data.fields.contact,fullFields.contact);
  assert.equal(writes.at(-1).data.fields.signDate,fullFields.signDate);
  assert.equal(writes.at(-1).data.fields.momLayout,'modern-v2');
  const persisted=writes.at(-1).data.fields;
  assert.equal(persisted.previous,fullFields.previous,'Unedited legacy HTML stored byte-for-byte');
  assert.equal(persisted.previousFormat,undefined);
  assert.equal(persisted.result,plainText);
  assert.equal(persisted.resultFormat,'plain');
  assert.ok((await paper.textContent()).includes(plainText),'Plain text markers and line breaks remain literal');
  console.log('PM/MOM exact identity geometry, two-column photo default, plain editor and historical value preservation passed');
  await editor.getByRole('button',{name:'Terbitkan Dokumen',exact:true}).click();
  const publication=page.getByRole('dialog',{name:'Terbitkan Dokumen'});
  await publication.waitFor();
  assert.equal(writes.length,3,'Opening publication confirmation does not save');
  await publication.getByRole('button',{name:'Terbitkan Dokumen',exact:true}).click();
  await publication.waitFor({state:'hidden'});
  assert.equal(writes.length,4);
  assert.equal(writes.at(-1).publish,true);
  assert.equal(writes.at(-1).data.fields.number,'FULL-MOM-001');
  await page.waitForTimeout(1800);
  assert.equal(writes.length,4,'Publication does not create autosave');
  assert.equal(await current.isEditable(),false);
  assert.equal(await editor.getByRole('button',{name:'Simpan Draf',exact:true}).count(),0);
  assert.ok(!(await paper.textContent()).includes('ADDRESS-MARKER'),'Modern issued record stays modern');
  assert.equal(await paper.locator('.mom-modern-signatures').count(),4,'V2 retains new signing after publication');
  // Separate issued legacy record preserves its original date/footer and
  // signature block, even though the editor no longer offers these controls.
  const oldId='00000000-0000-4000-8000-000000000019';
  records.set(oldId,{id:oldId,version:4,updated:new Date().toISOString(),data:{...fullData,fields:{...fullFields,number:'HISTORICAL-ISSUED-MOM',projectName:'Historical issued project',issued:'true'}}});
  await page.reload();
  await page.getByRole('button',{name:/Arsip dokumen/}).click();
  await page.getByRole('dialog',{name:'Arsip dokumen'}).getByRole('button',{name:/Historical issued project/}).click();
  await paper.getByText('HISTORICAL-ISSUED-MOM',{exact:true}).waitFor({state:'attached'});
  const oldText=await paper.textContent();
  for(const marker of ['ADDRESS-MARKER','CONTACT-MARKER','Tanggal penutup','21 Juni 2027','CLOSING-MARKER','APPROVER-ONE-MARKER','APPROVER-TWO-MARKER'])assert.ok(oldText.includes(marker),marker+' lost from historical issued preview');
  assert.equal(await paper.locator('.paper-signature-space').count(),4);
  assert.equal(writes.length,4,'Opening historical issued record does not mutate it');
  const priorModernId='00000000-0000-4000-8000-000000000029';
  records.set(priorModernId,{id:priorModernId,version:4,updated:new Date().toISOString(),data:{...fullData,fields:{...fullFields,number:'HISTORICAL-V1-MOM',projectName:'Historical modern project',issued:'true',momLayout:'modern'}}});
  await page.reload();
  await page.getByRole('button',{name:/Arsip dokumen/}).click();
  await page.getByRole('dialog',{name:'Arsip dokumen'}).getByRole('button',{name:/Historical modern project/}).click();
  await paper.getByText('HISTORICAL-V1-MOM',{exact:true}).waitFor({state:'attached'});
  assert.equal(await paper.locator('.mom-modern-signatures,.mom-modern-revision,.mom-modern-closing').count(),0,'Already-issued v1 retains its exact previous structure');
  assert.equal(await paper.getByRole('heading',{name:'Penutup',exact:true}).count(),1);
  assert.ok(!(await paper.textContent()).includes('ADDRESS-MARKER'));
  assert.ok(!(await paper.textContent()).includes('Tanggal penutup'));
  assert.equal(writes.length,4,'Opening modern v1 archive does not mutate it');
  console.log('Manual-only draft, explicit publication, navigation warnings, cancel/discard, multiple approvals, historical issued layout and archive passed');
  assert.deepEqual(errors,[]);
  console.log('MOM identity fields, general meeting, authorized project selection, preview, payload and immutable saved link passed');
}finally{await browser?.close();await server.close();}