import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {createRequire} from 'node:module';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
const require=createRequire(new URL('../../self-hosted/package.json',import.meta.url));
const {chromium}=require('playwright');
const root=fileURLToPath(new URL('../',import.meta.url));
const fixture=`
import React from 'react';
import {createRoot} from 'react-dom/client';
import {Documents} from './apps/web/src/modules';
import {Bast} from './apps/web/src/bast';
import {LessonLearned} from './apps/web/src/lesson-learned';
import {newBastDraft} from './apps/web/src/bast-templates';
const user={id:'fixture',name:'Penguji',email:'qa@example.test',nik:'QA',role:'SUPER_ADMIN',locked:false,disabled:false,demo:false};
window.fetch=async (path,options)=> {
 const url=String(path);
 if(options?.method&&options.method!=='GET'){
   if(options.method==='PUT'&&url.includes('/documents/assignment/')&&window.allowAssignmentSave===true){
     const body=JSON.parse(options.body);window.assignmentSavedPayload=body;
     return Response.json({id:url.split('/').pop(),updated:'2026-12-26T00:00:00.000Z',version:1,data:body.data});
   }
   throw Error('Unexpected real write in fixture');
 }
 if(url.includes('/document-directory'))return Response.json([{pm:[{id:'qa-pm-1',name:'Penguji',title:'QA Former PM',unit:'QA Former Department'},{id:'qa-pm-2',name:'QA PM',title:'QA PM Title',unit:'QA PM Department'}],signers:[{id:'qa-signer',name:'QA Signer',title:'QA Signer Title',department:'QA Signer Department'}],authors:[]}]);
 if(url.includes('/lessons'))return Response.json({projects:[{id:'qa-project',name:'QA project',pm:'Penguji'}],records:[]});
 return Response.json([]);
};
const app=createRoot(document.getElementById('root'));
window.showFixture=kind=>app.render(kind==='lesson'?<LessonLearned key={kind} user={user} notify={()=>{}}/>:
 kind==='bast'?<Bast key={kind} projects={[]} userId={user.id} allowLogoChange canCreate canUpdate canDelete notify={()=>{}}/>:
 <Documents key={kind} kind={kind} projects={[{id:'qa-project',code:'QA',detail:{name:'QA project',pm:'Penguji',customer:'QA customer'}}]} user={user} notify={()=>{}}/>);
window.bastDefaults=['bast1','uat','golive','ceklis'].map(kind=>newBastDraft(kind).showLogo);
`;
const bundle=await build({stdin:{contents:fixture,resolveDir:root,loader:'tsx'},bundle:true,write:false,format:'iife',jsx:'automatic',
  define:{'import.meta.env.MODE':'"self-hosted"','import.meta.env.BASE_URL':'"/"'},loader:{'.css':'empty','.png':'dataurl','.svg':'dataurl','.woff2':'dataurl','.docx':'dataurl'},
  plugins:[{name:'fixture-pdf-worker',setup(plugin){plugin.onResolve({filter:/pdf\.worker\.min\.mjs\?url$/},()=>({path:'worker',namespace:'fixture-worker'}));plugin.onLoad({filter:/.*/,namespace:'fixture-worker'},()=>({contents:'export default "";',loader:'js'}));}}]});
const browser=await chromium.launch({headless:true});
try {
  const context=await browser.newContext({viewport:{width:1280,height:900}});
  await context.route('**/*',route=>route.request().url()==='https://fixture.example.test/'?route.fulfill({status:200,contentType:'text/html',body:'<main id="root"></main>'}):route.abort());
  const page=await context.newPage();
  page.on('pageerror',error=>console.error('PAGE',error.stack)); await page.goto('https://fixture.example.test/');
  await page.addScriptTag({content:bundle.outputFiles[0].text});
  assert.deepEqual(await page.evaluate(()=>window.bastDefaults),[false,false,false,false]);
  for(const [kind,title,minimum] of [['assignment','Informasi Dokumen',4],['risk','Informasi Dokumen',2],['mom','Informasi Dokumen',4],['bast','Informasi Dokumen',2],['lesson','Informasi Dokumen',3]]){
    await page.evaluate(kind=>window.showFixture(kind),kind);
    await page.getByRole('heading',{name:title,exact:true}).first().waitFor();
    const toggle=page.locator('.document-toolbar').getByLabel(/Tampilkan logo/i);
    await toggle.waitFor({state:'attached'});
    assert.equal(await toggle.isChecked(),false,kind+' initial logo');
    const editorToggle=page.locator('.document-logo-card').getByLabel(/Tampilkan logo/i);
    await editorToggle.check();
    assert.equal(await toggle.isChecked(),true,kind+' editor toggle synchronized to preview');
    await toggle.uncheck();
    assert.equal(await editorToggle.isChecked(),false,kind+' preview toggle synchronized to editor');
    const structure=await page.locator('.document-editor-pane .document-field-card h3').allTextContents();
    assert.equal(structure[0],'Informasi Dokumen',kind+' first card');
    assert.equal(structure[1],'Informasi Proyek',kind+' second card');
    for(const title of ['Penandatanganan','Logo Dokumen','Kesiapan terbit'])assert.ok((await page.locator('.document-editor-pane h3').allTextContents()).includes(title),kind+' '+title);
    const headingOrder=await page.locator('.document-editor-pane h3').allTextContents();
    assert.ok(headingOrder.lastIndexOf('Penandatanganan')<headingOrder.lastIndexOf('Logo Dokumen')&&headingOrder.lastIndexOf('Logo Dokumen')<headingOrder.lastIndexOf('Kesiapan terbit'),kind+' signer/logo/readiness order');
    assert.equal(await page.getByRole('heading',{level:2,name:/^(Detail penunjukan|Isi notulen|Isi dokumen|Editor Lesson Learned|Isi Data Dokumen)$/i}).count(),0,kind+' redundant title removed');
    const count=await page.locator('.document-field-card,.risk-document-editor>.panel').count();
    assert.ok(count>=minimum,kind+' card count '+count);
    if(['assignment','risk','mom','lesson'].includes(kind)){
      const mode=page.locator('label').filter({hasText:'Penomoran'}).locator('select').first();
      assert.equal(await mode.inputValue(),'Otomatis',kind+' auto mode default');
      await mode.press('Enter');
      const search=page.getByRole('combobox',{name:'Cari penomoran',exact:true});
      await search.waitFor();
      await search.fill('Manual');
      await page.getByRole('listbox',{name:'Penomoran'}).getByRole('option',{name:'Manual',exact:true}).click();
      assert.equal(await mode.inputValue(),'Manual',kind+' manual mode');
      const number=kind==='lesson'?page.locator('#ll-number'):page.locator('input[maxlength="160"]').first();
      await number.fill('QA-MANUAL-001');
      const source=page.locator('.document-page-source');
      assert.ok((await source.textContent()).includes('QA-MANUAL-001'),kind+' manual preview number');
      await mode.press('Enter');await search.fill('Otomatis');
      await page.getByRole('listbox',{name:'Penomoran'}).getByRole('option',{name:'Otomatis',exact:true}).click();
      assert.ok(!(await source.textContent()).includes('QA-MANUAL-001'),kind+' automatic clears manual draft number');
    }
    if(kind==='assignment'){
      const classification=page.locator('select.document-classification');
      for(const value of ['Big','Sedang','Small']){
        await classification.selectOption(value);
        assert.ok((await classification.getAttribute('class')).includes('document-classification-'+value));
      }
      assert.equal(await page.getByRole('button',{name:'Terbitkan Dokumen',exact:true}).count(),1);
      const editor=page.locator('.document-editor-pane');
      const dateField=editor.locator('label').filter({hasText:'Tanggal surat'}).first();
      assert.ok((await dateField.getAttribute('class')).includes('span-full'),'date full width');
      assert.ok((await classification.locator('xpath=ancestor::label').getAttribute('class')).includes('span-full'),'classification full width');
      for(const label of ['Nama proyek','Nomor proyek','Pelanggan','Jabatan PM','Department','Jabatan'])assert.equal(await editor.getByText(label,{exact:true}).count(),0,'derived field hidden: '+label);
      await page.locator('#assignment-project').click();
      await page.getByRole('listbox',{name:'Proyek'}).getByRole('option',{name:/QA project/}).click();
      await page.locator('#assignment-manager').click();
      await page.getByRole('listbox',{name:'Nama manajer proyek'}).getByRole('option',{name:'QA PM',exact:true}).click();
      await page.getByRole('button',{name:/^Nama:/}).click();
      await page.getByRole('listbox',{name:'Nama'}).getByRole('option',{name:'QA Signer',exact:true}).click();
      const paper=page.locator('.document-page-source .assignment-paper');
      for(const text of ['QA project','QA customer','QA PM Title','QA PM Department','QA Signer Title','QA Signer Department'])assert.ok((await paper.textContent()).includes(text),'derived preview metadata: '+text);
      assert.equal(await page.getByRole('button',{name:'Terbitkan Dokumen',exact:true}).isEnabled(),true,'valid draft can publish without signature image');
      await page.evaluate(()=>window.allowAssignmentSave=true);
      await page.getByRole('button',{name:'Simpan draf',exact:true}).click();
      await page.waitForFunction(()=>Boolean(window.assignmentSavedPayload));
      const payload=await page.evaluate(()=>window.assignmentSavedPayload);
      assert.equal(payload.publish,false);
      assert.deepEqual(Object.fromEntries(['projectName','projectNo','customer','pmId','pm','pmTitle','pmUnit','signerId','signerName','signerTitle','signerDepartment'].map(key=>[key,payload.data.fields[key]])),{projectName:'QA project',projectNo:'QA',customer:'QA customer',pmId:'qa-pm-2',pm:'QA PM',pmTitle:'QA PM Title',pmUnit:'QA PM Department',signerId:'qa-signer',signerName:'QA Signer',signerTitle:'QA Signer Title',signerDepartment:'QA Signer Department'});
      assert.equal(payload.data.projectId,'qa-project');
      assert.ok(!payload.data.signatures.signer);
      await page.evaluate(()=>window.allowAssignmentSave=false);
    }
    if(kind==='mom'){
      const project=page.locator('#document-project');
      assert.ok((await project.textContent()).includes('Rapat Umum'));
      await project.click();
      await page.getByRole('listbox',{name:'Proyek terkait'}).getByRole('option',{name:/QA project/}).click();
      assert.ok((await project.textContent()).includes('QA project'));
      await project.click();
      await page.getByRole('listbox',{name:'Proyek terkait'}).getByRole('option',{name:'Rapat Umum / Tidak terkait proyek'}).click();
      assert.ok((await project.textContent()).includes('Rapat Umum'));
    }
    if(kind!=='bast'){
      const cards=page.locator('.document-field-card').filter({has:page.getByRole('heading',{name:'Informasi Dokumen',exact:true})});
      assert.ok(await cards.count(),kind+' document identity first');
    }
    if(kind!=='mom'){
      const headings=await page.locator('.document-editor-pane h3').allTextContents();
      assert.ok(headings.lastIndexOf('Penandatanganan')>=0&&headings.lastIndexOf('Penandatanganan')<headings.lastIndexOf('Kesiapan terbit'),kind+' readiness after signatures');
      if(kind==='bast')assert.equal(await page.locator('.document-editor-footer').getByRole('button',{name:'Terbitkan Dokumen',exact:true}).count(),1);
      const cta={assignment:'Penunjukan PM Baru',risk:'Daftar Risiko Baru',bast:'BAST Baru',lesson:'Lesson Learned Baru'}[kind];
      await page.getByRole('button',{name:cta,exact:true}).waitFor({state:'attached'});
      assert.ok(await page.getByRole('heading',{name:'Kesiapan terbit',exact:true}).count(),kind+' readiness');
      assert.equal(await page.getByRole('button',{name:'Cetak',exact:true}).count(),1,kind+' print control');
    }
    if(kind==='lesson'){
      assert.equal(await page.getByRole('button',{name:'Edit struktur checklist',exact:true}).count(),1);
      assert.equal(await page.getByRole('button',{name:'Arsip dokumen (0)',exact:true}).count(),1);
      assert.equal(await page.getByRole('button',{name:/Kembali.*Arsip Lesson Learned/}).count(),0);
      assert.ok(await page.getByRole('radio',{name:'Ya',exact:true}).count()>0);
      const paper=page.locator('.document-page-source .lesson-paper').first();
      assert.equal(await paper.locator('header').getByText('SDD-FM-PMO-01-03').count(),0);
      assert.equal(await paper.locator('header strong').count(),0);
      assert.equal(await paper.locator('h2').first().textContent(),'PROJECT LESSONS-LEARNED CHECKLIST');
      assert.equal(await paper.locator('header img').count(),0);
      assert.equal(await paper.getByRole('heading',{name:'PROJECT LESSONS-LEARNED CHECKLIST',exact:true}).count(),1); assert.equal(await paper.getByRole('heading',{name:'PROJECT LESSONS-LEARNED DESCRIPTION',exact:true}).count(),1);
      assert.ok(!(await paper.textContent()).includes('PT. SWADHARMA DUTA DATA'));
    }
    console.log('PASS '+kind+' default logo unchecked, separate cards and preview title');
  }
}finally{await browser.close();}
