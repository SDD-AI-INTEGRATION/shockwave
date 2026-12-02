// Run after build:self-hosted and backend build, against a disposable test database.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {resolve} from 'node:path';
import express from 'express';
import argon2 from 'argon2';
import {Pool} from 'pg';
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
  await app.listen(0,'127.0.0.1');
  const origin=await app.getUrl();
  process.env.APP_ORIGIN=origin;
  browser=await chromium.launch({executablePath:process.env.BROWSER_EXECUTABLE_PATH||undefined,headless:true,args:['--no-sandbox']});
  const page=await browser.newPage();
  await page.goto(origin);
  await page.locator('#login-id').fill('sites@example.test');
  await page.locator('#login-password').fill(password);
  await page.getByRole('button',{name:'Masuk',exact:true}).click();
  await page.getByRole('heading',{name:'Proyek',exact:true}).waitFor();
  await page.getByRole('button',{name:'Tanya asisten',exact:true}).click();
  await page.getByLabel('Model GPT').selectOption('gpt-6.1-sol');
  await page.getByLabel('Pesan',{exact:true}).fill('Ringkas progres');
  const pending=page.waitForRequest(r=>r.url().endsWith('/api/assistant/ask'));
  await page.getByRole('button',{name:'Kirim',exact:true}).click();
  assert.equal((await pending).postDataJSON().model,'gpt-6.1-sol');
  // The empty portfolio avoids a paid request while exercising the authenticated backend.
  await page.getByRole('log').getByText(/belum ada proyek|Portofolio:|tidak ada proyek/i).first().waitFor();
  const denied=await page.request.post(origin+'/api/assistant/ask',{headers:{Origin:origin},data:{question:'Ringkas progres',model:'unconfigured'}});
  assert.equal(denied.status(),400);
  // A project written by one session is readable by a member and hidden from an unrelated user.
  const members=await pool.query(
    "INSERT INTO users(email,name,password_hash,role) VALUES ('member@example.test','Member',$1,'pm'),('other@example.test','Other',$1,'pm') RETURNING id,email",
    [await argon2.hash(password)]);
  const created=await page.request.post(origin+'/api/projects',{headers:{Origin:origin},data:{
    code:'SHARED-QA',name:'Proyek Bersama QA',customer:'SDD',start_date:'2026-01-01',end_date:'2026-12-31'
  }});
  assert.ok(created.ok());
  const project=await created.json();
  await pool.query('INSERT INTO project_members(project_id,user_id) VALUES($1,$2)',[project.id,members.rows[0].id]);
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
    await memberPage.close();
  }
  console.log('Sites login, project visibility across accounts, GPT selection, authenticated chat and model validation passed.');
} finally {
  await browser?.close();
  await app?.close();
  await pool.end();
  await db.query('DROP SCHEMA IF EXISTS '+schema+' CASCADE');
  await db.end();
}
