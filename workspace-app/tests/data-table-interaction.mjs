import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
const require = createRequire(new URL('../../self-hosted/package.json', import.meta.url));
const { chromium } = require('playwright');
const root = fileURLToPath(new URL('../', import.meta.url));
const fixture = `
import React from 'react';
import {createRoot} from 'react-dom/client';
import {DataTable} from './apps/web/src/ui';
const rows = Array.from({length:27},(_,i)=>({id:'D'+String(i+1).padStart(2,'0'),name:'Department '+(i+1),status:(i%2?'Nonaktif':'Aktif')}));
createRoot(document.getElementById('root')!).render(<DataTable rows={rows} rowKey={row=>row.id} columns={[
 {id:'code',label:'Kode',sort:row=>row.id,render:row=>row.id},
 {id:'name',label:'Nama',sort:row=>row.name,render:row=>row.name},
 {id:'status',label:'Status',sort:row=>row.status,render:row=>row.status}
]}/>);
`;
const result = await build({stdin:{contents:fixture,resolveDir:root,loader:'tsx'},bundle:true,write:false,format:'iife',jsx:'automatic',define:{'import.meta.env.MODE':'"self-hosted"'}});
const browser=await chromium.launch({headless:true});
try {
  const page=await browser.newPage({viewport:{width:1200,height:900}});
  await page.setContent('<main id="root"></main>');
  await page.addStyleTag({content:await readFile(new URL('../apps/web/src/styles.css',import.meta.url),'utf8')});
  await page.addScriptTag({content:result.outputFiles[0].text});
  const rows=page.locator('tbody tr');
  await rows.first().waitFor();
  const cells=()=>rows.first().locator('td').allTextContents();
  assert.equal(await rows.count(),10);
  assert.deepEqual((await cells()).slice(0,2),['1','D01']);
  assert.equal(await rows.nth(1).evaluate(el=>el.classList.contains('data-row-even')),true);
  assert.deepEqual(await page.getByLabel('Baris per halaman').locator('option').allTextContents(),['10','25','50','100']);
  await page.getByRole('button',{name:'Halaman berikutnya',exact:true}).click();
  await page.waitForFunction(()=>document.querySelector('tbody tr td')?.textContent==='11');
  assert.deepEqual((await cells()).slice(0,2),['11','D11']);
  await page.getByRole('button',{name:'Urutkan menurut Kode'}).click();
  await page.getByRole('button',{name:'Urutkan menurut Kode'}).click();
  await page.waitForFunction(()=>document.querySelector('tbody tr td:nth-child(2)')?.textContent==='D27');
  assert.deepEqual((await cells()).slice(0,2),['1','D27']);
  await page.getByLabel('Baris per halaman').selectOption('25');
  await page.waitForFunction(()=>document.querySelectorAll('tbody tr').length===25);
  await page.getByRole('button',{name:'Halaman berikutnya',exact:true}).click();
  await page.waitForFunction(()=>document.querySelectorAll('tbody tr').length===2);
  assert.equal((await cells())[0],'26');
  await page.getByLabel('Filter kolom tabel').selectOption('code');
  await page.getByLabel('Cari data tabel').fill('D02');
  await page.waitForFunction(()=>document.querySelectorAll('tbody tr').length===1);
  assert.deepEqual((await cells()).slice(0,2),['1','D02']);
  await page.getByLabel('Cari data tabel').fill('zzzz');
  await page.getByText('Tidak ada data yang cocok.',{exact:true}).waitFor();
  assert.equal(await rows.count(),0);
  console.log('PASS DataTable: pagination 10/25/50/100, ordinal continuous, zebra, asc/desc, field filter, reset and empty state');
}finally {await browser.close();}
