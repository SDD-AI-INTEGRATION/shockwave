// Run after build:self-hosted and backend build, against a disposable test database.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {resolve} from 'node:path';
import express from 'express';
import argon2 from 'argon2';
import {Pool} from 'pg';
import {unzipSync,strFromU8} from 'fflate';
import {buffer} from 'node:stream/consumers';
import {chromium} from 'playwright';
import {createApp} from '../backend/dist/app.js';
import {migrate} from '../backend/dist/migrate.js';

assert.ok(process.env.DATABASE_URL,'DATABASE_URL diperlukan untuk tes.');
const db=new Pool({connectionString:process.env.DATABASE_URL});
const schema='test_'+randomUUID().replaceAll('-','');
const pool=new Pool({connectionString:process.env.DATABASE_URL,options:'-c search_path='+schema+',public'});
const password=randomUUID();
let app,browser;
try {
  await db.query('CREATE SCHEMA '+schema);
  await migrate(pool);
  await pool.query("INSERT INTO users(email,name,password_hash,role) VALUES('sites@example.test','Sites QA',$1,'admin')",[await argon2.hash(password)]);
  process.env.OPENAI_API_KEY='synthetic-key-for-status-only';
  process.env.OPENAI_MODEL='auto';
  process.env.ASSISTANT_AI='on';
  app=await createApp(pool);
  app.use(express.static(resolve('../workspace-app/dist-self-hosted')));
  await app.listen(Number(process.env.SMOKE_API_PORT || 0),'127.0.0.1');
  const origin=process.env.SMOKE_FRONTEND_ORIGIN || await app.getUrl();
  process.env.APP_ORIGIN=origin;
  browser=await chromium.launch({executablePath:process.env.BROWSER_EXECUTABLE_PATH||undefined,headless:true,args:['--no-sandbox']});
  const page=await browser.newPage();
  const startupErrors=[];
  page.on('pageerror',e=>startupErrors.push(e.message));
  const violations=[];
  if(process.env.SMOKE_FRONTEND_ORIGIN){
    await page.exposeFunction('recordCsp',directive=>violations.push(directive));
    await page.addInitScript(()=>document.addEventListener('securitypolicyviolation',e=>window.recordCsp([e.effectiveDirective,e.sourceFile,e.lineNumber,e.blockedURI])));
    for(const path of ['/','/fase-1/operations.html']){
      const response=await page.request.get(origin+path);
      const policy=response.headers()['content-security-policy'];
      assert.match(policy,/script-src 'self';/);
      assert.ok(policy.includes(path==='/'?"frame-ancestors 'none'":"frame-ancestors 'self'"));
      const html=await response.text();
      const externalOnly=await page.evaluate(source=>{
        const doc=new DOMParser().parseFromString(source,'text/html');
        return [...doc.scripts].every(script=>script.getAttribute('src') && !script.textContent.trim());
      },html);
      assert.ok(externalOnly,'HTML statis harus memuat script eksternal.');
    }
  }
  await page.goto(origin);
  try {
    await page.locator('#login-id').fill('sites@example.test');
  } catch(error) {
    assert.deepEqual(startupErrors,[],'Uncaught browser errors before login');
    throw error;
  }
  assert.deepEqual(startupErrors,[],'Login must render without uncaught browser errors');
  await page.locator('#login-password').fill(password);
  await page.getByRole('button',{name:'Masuk',exact:true}).click();
  await page.getByRole('heading',{name:'Proyek',exact:true}).waitFor();
  assert.deepEqual(startupErrors,[],'Authenticated workspace must render without uncaught browser errors');
  // Persist an annual target through the browser and verify the period-specific dashboard.
  await page.getByRole('button',{name:'Pengaturan',exact:true}).click();
  await page.getByRole('tab',{name:'Target korporat',exact:true}).click();
  await page.getByRole('button',{name:'Tambah tahun',exact:true}).click();
  const targetForm=page.getByRole('dialog',{name:'Tambah target korporat'});
  await targetForm.locator('input[name=year]').fill('2027');
  await targetForm.locator('input[name=amount]').fill('120000000');
  for(let i=0;i<4;i++)await targetForm.locator('input[name=quarter-'+i+']').fill('25');
  await targetForm.getByRole('button',{name:'Simpan',exact:true}).click();
  await page.getByRole('button',{name:'Ubah target 2027'}).waitFor();
  await page.getByRole('button',{name:'Proyek',exact:true}).first().click();
  const targetSummary=page.getByRole('region',{name:'Target pendapatan korporat'});
  await targetSummary.getByLabel('Bulan target').selectOption('6');
  await targetSummary.getByText('Rp 60.000.000',{exact:true}).waitFor();
  assert.equal((await pool.query('SELECT amount FROM corporate_targets WHERE year=2027')).rows[0].amount,'120000000');
  await page.getByRole('button',{name:'Tanya asisten',exact:true}).click();
  assert.equal(await page.getByLabel('Model GPT').count(),0);
  await page.getByLabel('Pesan',{exact:true}).fill('Ringkas progres');
  const pending=page.waitForRequest(r=>r.url().endsWith('/api/assistant/ask'));
  await page.getByRole('button',{name:'Kirim',exact:true}).click();
  assert.equal((await pending).postDataJSON().model,undefined);
  // The empty portfolio avoids a paid request while exercising the authenticated backend.
  await page.getByRole('log').getByText(/belum ada proyek|Portofolio:|tidak ada proyek/i).first().waitFor();
  const denied=await page.request.post(origin+'/api/assistant/ask',{headers:{Origin:origin},data:{question:'Ringkas progres',model:'unconfigured'}});
  assert.equal(denied.status(),400);
  // A project written by one session is readable by a member and hidden from an unrelated user.
  const members=await pool.query(
    "INSERT INTO users(email,name,password_hash,role) VALUES ('member@example.test','Member',$1,'pm'),('other@example.test','Other',$1,'pm') RETURNING id,email",
    [await argon2.hash(password)]);
  await page.getByRole('button',{name:'Tutup asisten',exact:true}).click();
  await page.getByRole('button',{name:'Tambah proyek',exact:true}).first().click();
  const form=page.getByRole('dialog',{name:'Tambah proyek'});
  await form.locator('input[name=name]').fill('Proyek Bersama QA');
  await form.locator('select[name=pillarId]').selectOption('pilar-infrastruktur-jaringan');
  await form.getByRole('button',{name:'Simpan proyek'}).click();
  await page.getByRole('button',{name:'Proyek Bersama QA',exact:true}).waitFor();
  await page.reload();
  await page.getByRole('button',{name:'Proyek Bersama QA',exact:true}).waitFor();
  const {rows:[project]}=await pool.query("SELECT id FROM projects WHERE name='Proyek Bersama QA'");
  await pool.query('INSERT INTO project_members(project_id,user_id) VALUES($1,$2)',[project.id,members.rows[0].id]);
  const send=(path,method='GET',data)=>page.request.fetch(origin+path,{method,headers:{Origin:origin},data});
  const ok=async response=>{assert.ok(response.ok(),await response.text());return response.json()};
  const mom=randomUUID();
  for(const [kind,id,data] of [
    ['mom',mom,{fields:{purpose:'Uji Notulen'},projectId:project.id}],
    ['risk',randomUUID(),{fields:{},projectId:project.id,risks:[]}],
    ['assignment',randomUUID(),{fields:{date:'2026-12-01'},projectId:project.id}],
    ['operations',project.id,{wbs:[]}],
    ['logbook','logbook-'+project.id+'-W3',{projectId:project.id,week:3,entries:[]}]
  ]){
    const path='/api/v1/documents/'+kind+'/'+id;
    assert.equal((await ok(await send(path,'PUT',{version:0,data}))).version,1);
    assert.equal((await ok(await send(path))).version,1);
    assert.equal((await send(path,'PUT',{version:0,data})).status(),409);
  }
  const group=await ok(await send('/api/v1/workspace/groups','POST',{name:'Pembaca QA',menus:['projects','mom'],edit:false}));
  await ok(await send('/api/v1/workspace/users/'+members.rows[0].id,'PATCH',{groupId:group.id}));
  const exportEvent=page.waitForEvent('download');
  await page.getByRole('button',{name:'Ekspor Excel',exact:true}).click();
  assert.match((await exportEvent).suggestedFilename(),/xlsx$/);
  for(const [index,member] of members.rows.entries()){
    const memberPage=await browser.newPage();
    await memberPage.goto(origin);
    await memberPage.locator('#login-id').fill(member.email);
    await memberPage.locator('#login-password').fill(password);
    await memberPage.getByRole('button',{name:'Masuk',exact:true}).click();
    await memberPage.getByRole('heading',{name:'Daftar proyek',exact:true}).waitFor();
    const row=memberPage.getByText('Proyek Bersama QA',{exact:true});
    if(index===0)await row.first().waitFor();
    else assert.equal(await row.count(),0);
    const restricted=await memberPage.request.put(origin+'/api/v1/documents/mom/'+mom,{headers:{Origin:origin},data:{version:1,data:{projectId:project.id,fields:{}}}});
    assert.equal(restricted.status(),403);
    const docs=await memberPage.request.get(origin+'/api/v1/documents/mom');
    assert.equal((await docs.json()).length,index===0?1:0);
    await memberPage.close();
  }
  await page.getByRole('button',{name:'Rapat korporat',exact:true}).first().click();
  await page.getByRole('button',{name:'Buat rapat',exact:true}).first().click();
  const meetingForm=page.getByRole('dialog',{name:'Buat rapat'});
  await meetingForm.getByLabel('Tanggal rapat',{exact:true}).fill('03/12/2026');
  await meetingForm.locator('input[name=title]').fill('Rapat QA');
  await meetingForm.getByRole('button',{name:/^Moderator:/}).click();
  await page.getByRole('option',{name:/Sites QA/}).click();
  await meetingForm.getByRole('button',{name:'Buat rapat',exact:true}).click();
  await page.getByRole('heading',{name:'Rapat QA',exact:true}).waitFor();
  await page.getByRole('button',{name:'Informasi rapat'}).click();
  const meetingInfo=page.getByRole('dialog',{name:'Informasi rapat'});
  await meetingInfo.getByRole('button',{name:'Edit',exact:true}).click();
  await meetingInfo.getByRole('button',{name:/^Moderator: Sites QA/}).waitFor();
  await meetingInfo.locator('textarea').fill('Tinjauan proyek QA');
  await meetingInfo.getByRole('button',{name:'Simpan',exact:true}).click();
  await meetingInfo.locator('dd').filter({hasText:'Tinjauan proyek QA'}).waitFor();
  await meetingInfo.getByRole('button',{name:'Tutup',exact:true}).click();
  await page.getByRole('button',{name:'Proyek',exact:true}).first().click();
  const failures=[];
  page.on('pageerror',e=>failures.push(e.message));
  page.on('response',r=>{if(r.url().includes('/api/')&&r.status()>=400)failures.push(r.status()+' '+new URL(r.url()).pathname)});
  for(const title of ['Rapat korporat','Penunjukan PM','Daftar risiko','Operasional','Notulen (MOM)','BAST','Lesson Learned','Pengaturan']){
    await page.getByRole('button',{name:title,exact:true}).first().click();
    await page.locator('main').waitFor();
    await page.getByRole('heading',{name:title,exact:true}).first().waitFor();
  }
  await page.getByRole('button',{name:'BAST',exact:true}).first().click();
  for(const template of ['BAST Pekerjaan','Laporan Monitoring PDN','Pernyataan Verifikasi PDN']){
    await page.getByRole('tab',{name:template,exact:true}).click();
    await page.getByRole('button',{name:'Muat contoh',exact:true}).click();
    const confirm=page.getByRole('dialog').getByRole('button',{name:'Muat contoh',exact:true});
    if(await confirm.count())await confirm.click();
    for(const format of ['Word','PDF']){
      await page.getByRole('button',{name:'Unduh',exact:true}).click();
      const pendingFile=page.waitForEvent('download');
      await page.getByRole('menuitem',{name:new RegExp(format)}).click();
      const file=await pendingFile;
      assert.ok(file.suggestedFilename().startsWith(template.replaceAll(' ','-')));
      const bytes=await buffer(await file.createReadStream());
      if(format==='Word')assert.match(strFromU8(unzipSync(bytes)['word/document.xml']),/<w:tbl>/);
      else assert.equal(bytes.subarray(0,5).toString(),'%PDF-');
    }
  }
  assert.deepEqual(failures,[]);
  assert.deepEqual(violations,[]);
  await pool.query('UPDATE users SET must_change_password=true WHERE id=$1',[members.rows[0].id]);
  const temporary=await browser.newPage();
  await temporary.goto(origin);
  await temporary.locator('#login-id').fill(members.rows[0].email);
  await temporary.locator('#login-password').fill(password);
  await temporary.getByRole('button',{name:'Masuk',exact:true}).click();
  const replacement=randomUUID();
  await temporary.locator('input[name=old]').fill(password);
  await temporary.locator('input[name=password]').fill(replacement);
  await temporary.locator('input[name=confirm]').fill(replacement);
  await temporary.getByRole('button',{name:'Simpan',exact:true}).click();
  await temporary.locator('#login-id').fill(members.rows[0].email);
  await temporary.locator('#login-password').fill(replacement);
  await temporary.getByRole('button',{name:'Masuk',exact:true}).click();
  await temporary.getByRole('heading',{name:'Daftar proyek',exact:true}).waitFor();
  await temporary.close();
  console.log('Sites login, project creation and visibility across three accounts, document versions, access groups, Excel download, authenticated chat and model validation passed.');
} finally {
  await browser?.close();
  await app?.close();
  await pool.end();
  await db.query('DROP SCHEMA IF EXISTS '+schema+' CASCADE');
  await db.end();
}
