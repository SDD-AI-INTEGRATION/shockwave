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
 if(options?.method&&options.method!=='GET')throw Error('Unexpected real write in fixture');
 const url=String(path);
 if(url.includes('/document-directory'))return Response.json({pm:[],signers:[],authors:[]});
 if(url.includes('/lessons'))return Response.json({projects:[],records:[]});
 return Response.json([]);
};
const app=createRoot(document.getElementById('root'));
window.showFixture=kind=>app.render(kind==='lesson'?<LessonLearned key={kind} user={user} notify={()=>{}}/>:
 kind==='bast'?<Bast key={kind} projects={[]} userId={user.id} allowLogoChange canCreate canUpdate canDelete notify={()=>{}}/>:
 <Documents key={kind} kind={kind} projects={[]} user={user} notify={()=>{}}/>);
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
  page.on('pageerror',error=>console.error('PAGE',error.message)); await page.goto('https://fixture.example.test/');
  await page.addScriptTag({content:bundle.outputFiles[0].text});
  assert.deepEqual(await page.evaluate(()=>window.bastDefaults),[false,false,false,false]);
  for(const [kind,title,minimum] of [['assignment','Informasi proyek',4],['risk','Identitas daftar risiko',2],['mom','Isi notulen',4],['bast','Identitas dokumen',2],['lesson','Identitas dokumen',3]]){
    await page.evaluate(kind=>window.showFixture(kind),kind);
    await page.getByRole('heading',{name:title,exact:true}).first().waitFor();
    const toggle=page.getByLabel('Tampilkan logo',{exact:true});
    await toggle.waitFor({state:'attached'});
    assert.equal(await toggle.isChecked(),false,kind+' initial logo');
    const count=await page.locator('.document-field-card,.risk-document-editor>.panel').count();
    assert.ok(count>=minimum,kind+' card count '+count);
    if(kind==='lesson'){
      const paper=page.locator('.document-page-source .lesson-paper').first();
      assert.equal(await paper.locator('header').getByText('SDD-FM-PMO-01-03').count(),0);
      assert.equal(await paper.locator('header strong').count(),0);
      assert.equal(await paper.locator('h2').textContent(),'PROJECT LESSONS-LEARNED CHECKLIST');
      assert.equal(await paper.locator('header img').count(),0);
    }
    console.log('PASS '+kind+' default logo unchecked, separate cards and preview title');
  }
}finally{await browser.close();}
