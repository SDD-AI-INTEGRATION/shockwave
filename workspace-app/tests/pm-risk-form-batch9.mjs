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
   if(options.method==='PUT'&&(url.includes('/documents/assignment/')||url.includes('/documents/risk/'))&&window.allowAssignmentSave===true){
     const body=JSON.parse(options.body);window.assignmentSavedPayload=body;
     return Response.json({id:url.split('/').pop(),updated:'2026-12-26T00:00:00.000Z',version:1,data:body.data});
   }
   throw Error('Unexpected real write in fixture');
 }
 if(url.includes('/document-directory'))return Response.json([{pm:[{id:'qa-pm-1',name:'Penguji',title:'QA Former PM',unit:'QA Former Department'},{id:'qa-pm-2',name:'QA PM',title:'QA PM Title',unit:'QA PM Department'}],signers:[{id:'qa-signer',name:'QA Signer',title:'QA Signer Title',department:'QA Signer Department'}],authors:[{id:'fixture',name:'Penguji',title:'QA User',department:'QA User Department'},{id:'qa-signer',name:'QA Signer',title:'QA Signer Title',department:'QA Signer Department'}]}]);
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

  for(const kind of ['assignment','risk']){
    await page.evaluate(kind=>window.showFixture(kind),kind);
    await page.getByRole('heading',{name:'Informasi Dokumen',exact:true}).first().waitFor();
    const editor=page.locator('.document-editor-pane');
    const place=editor.locator('label').filter({hasText:'Tempat surat'}).first();
    const dateField=editor.locator('label').filter({hasText:'Tanggal surat'}).first();
    assert.ok((await dateField.getAttribute('class')).includes('span-full'));
    assert.ok(!(await place.getAttribute('class')).includes('span-full'),kind+' place half in auto');
    const mode=editor.locator('label').filter({hasText:'Penomoran'}).locator('select').first();
    await mode.press('Enter'); const search=page.getByRole('combobox',{name:'Cari penomoran',exact:true}); await search.fill('Manual'); await page.getByRole('listbox',{name:'Penomoran'}).getByRole('option',{name:'Manual',exact:true}).click();
    assert.ok((await place.getAttribute('class')).includes('span-full'),kind+' place full in manual');
    await mode.press('Enter'); await search.fill('Otomatis'); await page.getByRole('listbox',{name:'Penomoran'}).getByRole('option',{name:'Otomatis',exact:true}).click();
    assert.ok(!(await place.getAttribute('class')).includes('span-full'),kind+' restored half');
    if(kind==='assignment'){
      assert.equal(await editor.getByRole('heading',{name:'Project Manager',exact:true}).count(),1);
      continue;
    }
    assert.equal(await editor.getByText('Nama proyek pada dokumen',{exact:true}).count(),0);
    const heading=editor.getByRole('heading',{name:'Penandatanganan',exact:true});
    const signerCard=editor.locator('section').filter({has:heading}).last();
    const author=editor.locator('#risk-author'); assert.ok((await author.locator('xpath=ancestor::section[1]').textContent()).includes('Penandatanganan'));
    await page.locator('#document-project').click();
    await page.getByRole('listbox',{name:'Proyek terkait'}).getByRole('option',{name:/QA project/}).click();
    await author.click();
    await page.getByRole('listbox',{name:'Nama',exact:true}).getByRole('option',{name:'QA Signer',exact:true}).click();
    await place.locator('input').fill('Bandung QA');
    const paper=page.locator('.document-page-source .risk-paper');
    for(const text of ['QA project','QA Signer','QA Signer Title','QA Signer Department','Bandung QA'])assert.ok((await paper.textContent()).includes(text),text+' preview');
    await page.evaluate(()=>{delete window.assignmentSavedPayload;window.allowAssignmentSave=true;});
    await page.getByRole('button',{name:'Simpan draf',exact:true}).click();
    await page.waitForFunction(()=>Boolean(window.assignmentSavedPayload));
    const payload=await page.evaluate(()=>window.assignmentSavedPayload);
    assert.equal(payload.publish,false);
    assert.deepEqual(Object.fromEntries(['projectName','authorId','author','authorTitle','authorDepartment','place'].map(key=>[key,payload.data.fields[key]])),{projectName:'QA project',authorId:'qa-signer',author:'QA Signer',authorTitle:'QA Signer Title',authorDepartment:'QA Signer Department',place:'Bandung QA'});
    assert.equal(payload.data.projectId,'qa-project');
    assert.ok(!payload.data.signatures.author);
    await page.evaluate(()=>window.allowAssignmentSave=false);
  }
  console.log('PASS PM/Risk numbering-dependent place layout, hidden derived project field, canonical author metadata in preview and intercepted payload');
}finally{await browser.close();}
