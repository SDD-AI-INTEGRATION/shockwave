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
 if(url.includes('/document-directory?riskProjectId=')){const projectId=url.split('riskProjectId=')[1];return Response.json([{pm:[],signers:[],authors:[],riskProjectId:projectId,riskProjectAuthor:projectId==='qa-project'?{id:'actual-project-pm',name:'Actual Project PM',title:'Project Manager',department:'QA PM Department'}:null}]);}
 if(url.includes('/document-directory'))return Response.json([{pm:[{id:'qa-pm-1',name:'Penguji',title:'QA Former PM',unit:'QA Former Department'},{id:'qa-pm-2',name:'QA PM',title:'QA PM Title',unit:'QA PM Department'}],signers:[{id:'qa-signer',name:'QA Signer',title:'QA Signer Title',department:'QA Signer Department'}],authors:[{id:'fixture',name:'Penguji',title:'QA User',department:'QA User Department'},{id:'qa-signer',name:'QA Signer',title:'QA Signer Title',department:'QA Signer Department'}]}]);
 if(url.includes('/lessons'))return Response.json({projects:[{id:'qa-project',name:'QA project',pm:'Penguji'}],records:[]});
 return Response.json([]);
};
const app=createRoot(document.getElementById('root'));
window.showFixture=kind=>app.render(kind==='lesson'?<LessonLearned key={kind} user={user} notify={()=>{}}/>:
 kind==='bast'?<Bast key={kind} projects={[]} userId={user.id} allowLogoChange canCreate canUpdate canDelete notify={()=>{}}/>:
 <Documents key={kind} kind={kind} projects={[{id:'qa-project',code:'QA',detail:{name:'QA project',pm:'Actual Project PM',customer:'QA customer'}},{id:'no-pm-project',code:'NP',detail:{name:'Unlinked PM project',pm:'',customer:'QA customer'}}]} user={user} notify={()=>{}}/>);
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


  await page.evaluate(()=>window.showFixture('risk'));
  await page.getByRole('heading',{name:'Informasi Dokumen',exact:true}).waitFor();
  const editor=page.locator('.document-editor-pane');
  const author=editor.locator('#risk-author');
  const project=editor.locator('#document-project');
  assert.equal(await author.textContent(),'Pilih penandatangan');
  const combined=editor.locator('.risk-map-register-card');
  assert.equal(await combined.count(),1);
  assert.equal(await combined.getByRole('heading',{name:'Peta risiko',exact:true}).count(),1);
  assert.equal(await combined.getByRole('heading',{name:'Risiko terdaftar',exact:true}).count(),1);
  assert.equal(await combined.locator('.risk-map-embedded').count(),1);
  await project.click();
  await page.getByRole('listbox',{name:'Proyek terkait'}).getByRole('option',{name:/QA project/}).click();
  await page.waitForFunction(()=>document.querySelector('#risk-author')?.textContent.includes('Actual Project PM'));
  const paper=page.locator('.document-page-source .risk-paper');
  assert.ok((await paper.textContent()).includes('Actual Project PM'));
  assert.ok(!(await paper.textContent()).includes('Penguji'));
  assert.ok((await paper.locator('.assignment-signature').textContent()).includes('Project Manager'));
  assert.ok(!(await paper.locator('.assignment-signature').textContent()).includes('Penyusun'));
  await page.evaluate(()=>window.allowAssignmentSave=true);
  await page.getByRole('button',{name:'Simpan draf',exact:true}).click();
  await page.waitForFunction(()=>Boolean(window.assignmentSavedPayload));
  const defaultSaved=await page.evaluate(()=>window.assignmentSavedPayload);
  assert.equal(defaultSaved.data.fields.authorMode,'project-pm');
  assert.equal(defaultSaved.data.fields.authorId,'actual-project-pm');
  assert.equal(defaultSaved.data.fields.author,'Actual Project PM');
  assert.equal(defaultSaved.data.fields.authorDepartment,'QA PM Department');
  await page.evaluate(()=>{delete window.assignmentSavedPayload;window.allowAssignmentSave=false;});
  await project.click();
  await page.getByRole('listbox',{name:'Proyek terkait'}).getByRole('option',{name:/Unlinked PM project/}).click();
  await page.getByText('PM proyek belum terhubung ke akun aktif. Pilih penandatangan yang diizinkan.',{exact:true}).waitFor();
  assert.ok(!(await paper.textContent()).includes('Actual Project PM'));
  assert.ok(!(await paper.textContent()).includes('Penguji'));
  await author.click();
  await page.getByRole('listbox',{name:'Nama',exact:true}).getByRole('option',{name:'QA Signer',exact:true}).click();
  assert.ok((await paper.textContent()).includes('QA Signer'));
  await page.evaluate(()=>window.allowAssignmentSave=true);
  await page.getByRole('button',{name:'Simpan perubahan',exact:true}).click();
  await page.waitForFunction(()=>Boolean(window.assignmentSavedPayload));
  const manualSaved=await page.evaluate(()=>window.assignmentSavedPayload);
  assert.equal(manualSaved.data.fields.authorMode,'manual');
  assert.equal(manualSaved.data.fields.authorId,'qa-signer');
  assert.equal(manualSaved.data.projectId,'no-pm-project');
  console.log('PASS combined risk card, scoped default PM identity, unavailable PM explicit fallback, canonical draft payload and assignment-style preview');
}finally{await browser.close();}
