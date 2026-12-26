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
import {Audit} from './apps/web/src/account';
import {RecycleBin} from './apps/web/src/recycle-bin';
const actions=['record.create','record.read','record.update','record.delete','record.export','record.import'];
let rows=[{kind:'project',id:'qa-project',name:'QA fictional project',deleted_at:'2026-12-26T10:00:00Z'}];
window.__restoreCount=0;
window.fetch=async(url,options)=>{
 const path=String(url);
 if(path.endsWith('/audit-logs'))return new Response(JSON.stringify(actions.map((action,i)=>({id:i,actor:'QA',action,subject:'Fixture',time:'2026-12-26T10:00:00Z'}))));
 if(path.endsWith('/recycle-bin/project/qa-project/restore')&&options.method==='POST'){window.__restoreCount++;rows=[];return new Response('{}');}
 if(path.endsWith('/recycle-bin'))return new Response(JSON.stringify(rows));
 throw new Error('Unexpected request '+path);
};
createRoot(document.getElementById('root')!).render(<><Audit/><RecycleBin notify={()=>{}} changed={()=>{}}/></>);
`;
const result=await build({stdin:{contents:fixture,resolveDir:root,loader:'tsx'},bundle:true,write:false,format:'iife',jsx:'automatic',define:{'import.meta.env.MODE':'"self-hosted"'}});
const browser=await chromium.launch({headless:true});
try{
 const page=await browser.newPage({viewport:{width:1400,height:900}});
 await page.setContent('<main id="root"></main>');
 for(const file of ['design.css','styles.css'])await page.addStyleTag({content:await readFile(new URL('../apps/web/src/'+file,import.meta.url),'utf8')});
 await page.addScriptTag({content:result.outputFiles[0].text});
 const pills=page.locator('tbody .audit-action-badge .pill');
 await pills.first().waitFor();
 assert.deepEqual(await pills.allTextContents(),['C','R','U','D','E','I']);
 for(const theme of ['light','dark']){
  await page.evaluate(theme=>document.documentElement.dataset.theme=theme,theme);
  const colors=await pills.evaluateAll(els=>els.map(el=>getComputedStyle(el).color));
  assert.equal(new Set(colors).size,6);
 }
 const restore=page.getByRole('button',{name:'Pulihkan QA fictional project'});
 await restore.click();
 const dialog=page.getByRole('dialog',{name:'Pulihkan data'});
 await dialog.waitFor();
 assert.equal(await page.evaluate(()=>window.__restoreCount),0);
 await dialog.getByRole('button',{name:'Tidak',exact:true}).click();
 await dialog.waitFor({state:'hidden'});
 assert.equal(await page.evaluate(()=>window.__restoreCount),0);
 await restore.click();
 await dialog.getByRole('button',{name:'Iya',exact:true}).click();
 await dialog.waitFor({state:'hidden'});
 await page.getByText('Recycle Bin kosong.',{exact:true}).waitFor();
 assert.equal(await page.evaluate(()=>window.__restoreCount),1);
 console.log('PASS Audit: distinct six action colors (light/dark); Recycle Bin: cancel has no API write, confirm restores once.');
}finally{await browser.close();}