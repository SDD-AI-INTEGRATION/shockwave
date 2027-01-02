// Run after build:self-hosted and backend build, against a disposable test database.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {resolve} from 'node:path';
import {mkdir,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import express from 'express';
import argon2 from 'argon2';
import {Pool} from 'pg';
import {unzipSync,strFromU8,zipSync,strToU8} from 'fflate';
import {buffer} from 'node:stream/consumers';
import {chromium} from 'playwright';
import {createApp} from '../backend/dist/app.js';
import {migrate} from '../backend/dist/migrate.js';
import {verifyPhase3ProjectParity} from './phase3-project-smoke.mjs';
import {verifyPhase4ProjectScope} from './phase4-project-smoke.mjs';

assert.ok(process.env.DATABASE_URL,'DATABASE_URL diperlukan untuk tes.');
const db=new Pool({connectionString:process.env.DATABASE_URL});
const schema='test_'+randomUUID().replaceAll('-','');
const pool=new Pool({connectionString:process.env.DATABASE_URL,options:'-c search_path='+schema+',public'});
const password=randomUUID();
const temporaryPassword=randomUUID();
const originalStorageDir=process.env.STORAGE_DIR;
const testStorage=await mkdtemp(resolve(tmpdir(),'shockwave-sites-workbook-'));
process.env.STORAGE_DIR=testStorage;
let app,browser;
try {
  await db.query('CREATE SCHEMA '+schema);
  await migrate(pool);
  await pool.query("INSERT INTO users(email,name,password_hash,role,must_change_password) VALUES('sites@example.test','Sites QA',$1,'admin',true)",[await argon2.hash(temporaryPassword)]);
  // Synthetic unit fixture for C318, in the disposable test schema only.
  const qaUnit=(await pool.query("INSERT INTO master_units(name,code) VALUES('QA Unit','QA') RETURNING id")).rows[0].id;
  await pool.query("UPDATE users SET master_unit_id=$1 WHERE email='sites@example.test'",[qaUnit]);
  // C316 disposable account and groups.
  const deleteGroup=(await pool.query("INSERT INTO access_groups(name,menus,can_edit,can_approve,master_unit_id) VALUES('QA Delete Group',ARRAY['projects'],false,false,$1) RETURNING id",[qaUnit])).rows[0].id;
  const occupiedGroup=(await pool.query("INSERT INTO access_groups(name,menus,can_edit,can_approve,master_unit_id) VALUES('QA Occupied Group',ARRAY['projects'],false,false,$1) RETURNING id",[qaUnit])).rows[0].id;
  const deleteUser=(await pool.query("INSERT INTO users(email,name,password_hash,role,access_group_id,master_unit_id) VALUES('delete@example.test','QA Delete User',$1,'pm',$2,$3) RETURNING id",[await argon2.hash(password),occupiedGroup,qaUnit])).rows[0].id;
  // C329: eleven units and ten earlier targets, isolated disposable fixtures.
  await pool.query("INSERT INTO master_units(name,code) SELECT 'Pagination Unit '||lpad(n::text,2,'0'),'PAG-'||n FROM generate_series(1,10) n");
  await pool.query("INSERT INTO corporate_targets(year,amount,weights) SELECT n,1000000,ARRAY[2500,2500,2500,2500] FROM generate_series(2000,2009) n");
  // C336: preserve a pre-existing custom allocation when editing annual/quarterly targets.
  const existingMonthly=[2000,3000,5000,1000,4000,5000,2500,2500,5000,5000,3000,2000];
  await pool.query('UPDATE corporate_targets SET monthly=$1 WHERE year=2000',[existingMonthly]);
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
  await page.clock.setFixedTime(new Date('2027-02-12T05:00:00Z'));
  const evidence=process.env.SW_VISUAL_EVIDENCE_DIR;
  if(evidence)await mkdir(evidence,{recursive:true});
  async function capture(name){if(evidence)await page.screenshot({path:resolve(evidence,name+'.png'),animations:'disabled'});}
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
  // Compare the mandatory password screen to the real login page at identical sizes.
  const authViewports=[{width:1366,height:768},{width:390,height:844}];
  const originalViewport=page.viewportSize();
  const authVisualTokens=async()=>{
    // Compare resting styles, not transient hover/focus states after submitting login.
    await page.locator('main.login-screen .login-brand').hover();
    return page.evaluate(()=>{
    if(document.activeElement instanceof HTMLElement)document.activeElement.blur();
    const screen=document.querySelector('main.login-screen');
    const brand=screen.querySelector('.login-brand');
    const pane=screen.querySelector('.login-form-pane');
    const form=pane.querySelector('form.fields.login-form');
    const input=form.querySelector('input[type="password"]');
    const button=form.querySelector('.button.primary');
    const properties=(element,names)=>Object.fromEntries(names.map(name=>[name,getComputedStyle(element).getPropertyValue(name)]));
    return {
      logo:brand.querySelector('img').getAttribute('src'),
      grid:properties(screen,['display','grid-template-columns']),
      brand:properties(brand,['background-image','padding','justify-content']),
      pane:properties(pane,['background-color','padding','justify-items']),
      form:properties(form,['width','display','gap','font-family','color']),
      heading:properties(form.querySelector('h1'),['font-family','font-size','font-weight','color']),
      input:properties(input,['height','border-radius','border-color','background-color','font-size']),
      button:properties(button,['height','border-radius','color','font-size']),
      formLeft:form.getBoundingClientRect().left
    };
    });
  };
  const loginVisuals=[];
  for(const viewport of authViewports){
    await page.setViewportSize(viewport);
    loginVisuals.push(await authVisualTokens());
  }
  if(originalViewport)await page.setViewportSize(originalViewport);
  await page.locator('#login-password').fill(temporaryPassword);
  await page.getByRole('button',{name:'Masuk',exact:true}).click();
  await page.getByRole('heading',{name:'Ganti kata sandi sementara'}).waitFor();
  await page.waitForFunction(()=>{const button=[...document.querySelectorAll('button')].find(item=>item.textContent?.trim()==='Simpan kata sandi');return !!button&&!button.disabled});
  for(const [index,viewport] of authViewports.entries()){
    await page.setViewportSize(viewport);
    assert.deepEqual(await authVisualTokens(),loginVisuals[index],'Mandatory password change must match the actual login visual tokens');
    const layout=await page.evaluate(()=>{
      const screen=document.querySelector('main.login-screen');
      const brand=screen?.querySelector('.login-brand');
      const pane=screen?.querySelector('.login-form-pane');
      const form=pane?.querySelector('form.fields.login-form');
      if(!screen||!brand||!pane||!form)return null;
      const b=brand.getBoundingClientRect(),p=pane.getBoundingClientRect(),f=form.getBoundingClientRect();
      return {grid:getComputedStyle(screen).display,brandWidth:b.width,brandBottom:b.bottom,paneLeft:p.left,paneTop:p.top,formLeft:f.left,formRight:f.right,centerDelta:Math.abs((p.left+p.right-f.left-f.right)/2),overflow:document.documentElement.scrollWidth>innerWidth};
    });
    assert.ok(layout,'Required password screen uses the branded authentication layout');
    assert.equal(layout.grid,'grid');
    assert.ok(layout.brandWidth>0&&layout.centerDelta<3&&!layout.overflow,'Responsive form is centered without horizontal overflow');
    assert.ok(layout.paneTop>=layout.brandBottom-1,'Logo stays above the centered card on all viewports');
    assert.ok(Math.abs((layout.formLeft+layout.formRight)/2-viewport.width/2)<3,'Auth card is centered in the viewport');
    await capture('required-password-'+viewport.width);
  }
  if(originalViewport)await page.setViewportSize(originalViewport);
  await page.locator('input[name="old"]').fill(temporaryPassword);
  await page.locator('input[name="password"]').fill(password);
  await page.locator('input[name="confirm"]').fill(randomUUID());
  await page.getByRole('button',{name:'Simpan kata sandi',exact:true}).click();
  await page.getByRole('alert').filter({hasText:'Kedua kata sandi harus sama.'}).waitFor();
  await page.locator('input[name="password"]').fill(temporaryPassword);
  await page.locator('input[name="confirm"]').fill(temporaryPassword);
  await page.getByRole('button',{name:'Simpan kata sandi',exact:true}).click();
  await page.getByRole('alert').filter({hasText:'Gunakan password baru yang berbeda.'}).waitFor();
  await page.locator('input[name="password"]').fill(password);
  await page.locator('input[name="confirm"]').fill(password);
  await page.getByRole('button',{name:'Simpan kata sandi',exact:true}).click();
  await page.getByRole('heading',{name:'Masuk',exact:true}).waitFor();
  assert.equal((await pool.query("SELECT must_change_password FROM users WHERE email='sites@example.test'")).rows[0].must_change_password,false);
  await page.locator('#login-id').fill('sites@example.test');
  await page.locator('#login-password').fill(password);
  await page.getByRole('button',{name:'Masuk',exact:true}).click();
  await page.getByRole('heading',{name:'Proyek',exact:true}).waitFor();
  assert.deepEqual(startupErrors,[],'Authenticated workspace must render without uncaught browser errors');
  // Persist an annual target through the browser and verify the period-specific dashboard.
  await page.getByRole('button',{name:'Pengaturan',exact:true}).click();
  // Phase 7: verify shared visual tokens and manual keyboard activation of settings tabs.
  const settingsTabs=page.getByRole('tablist',{name:'Pengaturan'});
  const personalTab=settingsTabs.getByRole('tab',{name:'Personal',exact:true});
  await personalTab.focus();
  await page.keyboard.press('End');
  await page.keyboard.press('ArrowLeft');
  assert.deepEqual(await settingsTabs.getByRole('tab').allTextContents(),['Personal','Pengguna','Dokumen','Recycle Bin','Master']);
  const recycleTab=settingsTabs.getByRole('tab',{name:'Recycle Bin',exact:true});
  assert.equal(await recycleTab.evaluate(el=>el===document.activeElement),true);
  assert.equal(await recycleTab.getAttribute('aria-selected'),'false');
  await page.keyboard.press('Enter');
  await page.getByRole('region',{name:'Recycle Bin',exact:true}).getByText('Recycle Bin kosong.',{exact:true}).waitFor();
  await recycleTab.focus();
  await page.keyboard.press('ArrowLeft');
  const documentsTab=settingsTabs.getByRole('tab',{name:'Dokumen',exact:true});
  assert.equal(await documentsTab.evaluate(el=>el===document.activeElement),true);
  await page.keyboard.press('Enter');
  assert.equal(await documentsTab.getAttribute('aria-selected'),'true');
  await page.locator('.settings-document').getByText('Identitas dokumen',{exact:true}).waitFor();
  const tokenValues=await page.evaluate(()=>{
    const s=getComputedStyle(document.documentElement);
    return ['--compact-action-height','--tab-height','--filter-height','--badge-height','--touch-target'].map(k=>s.getPropertyValue(k).trim());
  });
  assert.deepEqual(tokenValues,['32px','36px','32px','24px','44px']); // Restyle: compact tabs; mobile touch target remains 44px.
  await settingsTabs.getByRole('tab',{name:'Pengguna',exact:true}).click();
  assert.equal(await page.locator('.settings-document').count(),0);
  const usersTable=page.locator('.settings-admin table.workspace-user-table');
  await usersTable.waitFor();
  await usersTable.locator('tbody tr').first().waitFor();
  assert.deepEqual(await usersTable.getByRole('columnheader').allTextContents(),['No.','Nama','Email','Grup','Department','Status','Tindakan']);
  const qaRow=usersTable.getByRole('row').filter({has:page.getByText('Sites QA',{exact:true})});
  // Verify the real authenticated API before testing the separately rendered value.
  const masterResponse=await page.request.get(origin+'/api/v1/workspace/master');
  assert.equal(masterResponse.status(),200,'C318: admin master directory must be readable');
  const masterDirectory=await masterResponse.json();
  assert.equal(masterDirectory.people.find(person=>person.email==='sites@example.test')?.unitId,qaUnit);
  assert.equal(masterDirectory.entries.find(entry=>entry.kind==='unit'&&entry.id===qaUnit)?.name,'QA Unit');
  const unitValue=qaRow.locator('td[data-label="Department"]');
  await unitValue.filter({hasText:'QA Unit'}).waitFor();
  assert.equal(await unitValue.innerText(),'QA Unit');
  // Verify that Pengguna saves the selected Department and refreshes project choices.
  const unitParityUser=masterDirectory.people.find(person=>person.email==='sites@example.test');
  const unitParityAlternate=masterDirectory.entries.find(entry=>entry.kind==='unit'&&entry.name==='Pagination Unit 01');
  assert.ok(unitParityUser&&unitParityAlternate);
  const unitParityButton=qaRow.getByRole('button',{name:'Ubah Department Sites QA',exact:true});
  const unitParityEditor=page.getByRole('dialog',{name:'Ubah Department pengguna',exact:true});
  async function changeUserUnitForParity(previous,next,label){
    await unitParityButton.click();
    const select=unitParityEditor.locator('select[name=unitId]');
    await select.waitFor();
    assert.equal(await select.inputValue(),previous);
    await select.selectOption(next);
    const updated=page.waitForResponse(response=>response.request().method()==='PATCH'&&new URL(response.url()).pathname==='/api/v1/workspace/user-unit');
    const catalogRefreshed=page.waitForResponse(response=>response.request().method()==='GET'&&new URL(response.url()).pathname==='/api/v1/projects/catalog'&&response.ok());
    await unitParityEditor.getByRole('button',{name:'Simpan Department',exact:true}).click();
    const result=await updated;
    assert.equal(result.status(),200,await result.text());
    await unitParityEditor.waitFor({state:'hidden'});
    await catalogRefreshed;
    await unitValue.filter({hasText:label}).waitFor();
    assert.equal(await unitValue.innerText(),label);
    assert.equal((await pool.query('SELECT master_unit_id FROM users WHERE id=$1',[unitParityUser.id])).rows[0].master_unit_id,next);
  }
  await changeUserUnitForParity(qaUnit,unitParityAlternate.id,'Pagination Unit 01');
  await changeUserUnitForParity(unitParityAlternate.id,qaUnit,'QA Unit');
  const rejectedUnit=await page.request.patch(origin+'/api/v1/workspace/user-unit',{headers:{Origin:origin,'X-Shockwave-Request':'1'},data:{userId:unitParityUser.id,unitId:randomUUID()}});
  assert.equal(rejectedUnit.status(),400);
  assert.equal((await pool.query('SELECT master_unit_id FROM users WHERE id=$1',[unitParityUser.id])).rows[0].master_unit_id,qaUnit);
  assert.equal(await qaRow.locator('td[data-label="Status"]').getByText('Aktif',{exact:true}).count(),1);
  assert.equal(await qaRow.getByRole('cell').count(),7);
  assert.equal(await qaRow.locator('td[data-label="Email"]').innerText(),'sites@example.test');
  assert.equal(await page.getByRole('button',{name:'Tambah Pengguna',exact:true}).evaluate(el=>getComputedStyle(el).minHeight),'36px');
  // Directory roles now appear under their Department. Global Super Admin is assignable from the user dialog.
  const departmentTable=page.getByRole('region',{name:'Department',exact:true});
  await departmentTable.getByRole('combobox',{name:'Baris per halaman',exact:true}).selectOption('25');
  const workspaceResponse=await page.request.get(origin+'/api/v1/workspace');
  assert.equal(workspaceResponse.status(),200);
  const workspaceDirectory=await workspaceResponse.json();
  const pmoAdminGroup=workspaceDirectory.groups.find(group=>group.id==='workspace-admin');
  const pmoUnit=workspaceDirectory.units.find(unit=>unit.id===pmoAdminGroup?.unitId);
  assert.ok(pmoUnit,'Administrator PMO must belong to a Department');
  const roleButton=unitName=>departmentTable.getByRole('row').filter({has:page.getByText(unitName,{exact:true})})
    .getByRole('button',{name:'Role akses',exact:true});
  await roleButton(pmoUnit.name).click();
  const pmoRoles=departmentTable.locator('.department-role-details');
  const pmoAdminRow=pmoRoles.locator('.workspace-role-table tbody tr').filter({has:page.getByText('Administrator PMO',{exact:true})});
  await pmoAdminRow.getByRole('button',{name:'Ubah role akses Administrator PMO',exact:true}).waitFor();
  assert.equal(await pmoAdminRow.getByRole('button',{name:'Hapus role akses Administrator PMO',exact:true}).count(),0);
  assert.equal(await pmoRoles.getByText('Super Admin',{exact:true}).count(),0);
  await page.getByRole('button',{name:'Tambah Pengguna',exact:true}).click();
  const addUserDialog=page.getByRole('dialog',{name:'Tambah Pengguna',exact:true});
  await addUserDialog.locator('select[name=unitId]').selectOption(qaUnit);
  assert.deepEqual(await addUserDialog.locator('select[name=groupId] option').filter({hasText:'Super Admin'}).allTextContents(),['Super Admin']);
  await page.keyboard.press('Escape');
  await addUserDialog.waitFor({state:'hidden'});
  assert.equal(await page.locator('.settings-admin').getByText('Bawaan',{exact:true}).count(),0,'C317: redundant built-in labels must not be displayed');
  await roleButton('QA Unit').click();
  const qaRoles=departmentTable.locator('.department-role-details');
  await qaRoles.locator('.workspace-role-table tbody tr').filter({has:page.getByText('QA Delete Group',{exact:true})})
    .getByRole('button',{name:'Ubah role akses QA Delete Group',exact:true}).click();
  const groupEditor=page.getByRole('dialog',{name:'Atur hak akses grup',exact:true});
  assert.equal(await groupEditor.getByLabel('Department',{exact:true}).inputValue(),'QA Unit');
  await groupEditor.getByRole('button',{name:'Simpan grup',exact:true}).click();
  const saveRole=page.waitForResponse(response=>response.request().method()==='PUT'&&new URL(response.url()).pathname.endsWith('/groups/'+deleteGroup));
  await page.getByRole('dialog',{name:'Ubah hak akses grup',exact:true}).getByRole('button',{name:'Simpan hak akses',exact:true}).click();
  const savedRole=await saveRole;
  assert.equal(savedRole.status(),200,await savedRole.text());
  await groupEditor.waitFor({state:'hidden'});
  assert.deepEqual((await pool.query('SELECT master_unit_id,can_edit,permissions FROM access_groups WHERE id=$1',[deleteGroup])).rows[0],{
    master_unit_id:qaUnit,can_edit:false,permissions:{dashboard:['read'],projects:['read']},
  });
  assert.equal(await qaRow.getByRole('button',{name:'Hapus pengguna Sites QA',exact:true}).count(),0);
  const deleteUserButton=usersTable.getByRole('button',{name:'Hapus pengguna QA Delete User',exact:true});
  await deleteUserButton.click();
  const deleteUserDialog=page.getByRole('dialog',{name:'Hapus pengguna',exact:true});
  await deleteUserDialog.getByRole('button',{name:'Batal',exact:true}).click();
  await deleteUserDialog.waitFor({state:'hidden'});
  assert.equal((await pool.query('SELECT active FROM users WHERE id=$1',[deleteUser])).rows[0].active,true);
  await deleteUserButton.click();
  await deleteUserDialog.getByRole('button',{name:'Hapus pengguna',exact:true}).click();
  await deleteUserDialog.waitFor({state:'hidden'});
  await deleteUserButton.waitFor({state:'detached'});
  assert.equal((await pool.query('SELECT active FROM users WHERE id=$1',[deleteUser])).rows[0].active,false);
  await qaRoles.getByRole('button',{name:'Hapus role akses QA Occupied Group',exact:true}).click();
  const deleteGroupDialog=page.getByRole('dialog',{name:'Hapus grup',exact:true});
  await deleteGroupDialog.getByRole('button',{name:'Hapus grup',exact:true}).click();
  await deleteGroupDialog.getByText(/Pindahkan anggota grup sebelum menghapusnya/).waitFor();
  await deleteGroupDialog.getByRole('button',{name:'Batal',exact:true}).click();
  await deleteGroupDialog.waitFor({state:'hidden'});
  const emptyGroupButton=qaRoles.getByRole('button',{name:'Hapus role akses QA Delete Group',exact:true});
  await emptyGroupButton.click();
  await deleteGroupDialog.getByRole('button',{name:'Hapus grup',exact:true}).click();
  await deleteGroupDialog.waitFor({state:'hidden'});
  await emptyGroupButton.waitFor({state:'detached'});
  assert.equal((await pool.query('SELECT count(*)::int AS n FROM access_groups WHERE id=$1',[deleteGroup])).rows[0].n,0);
  await capture('administration-desktop');
  const desktopViewport=page.viewportSize();
  await page.setViewportSize({width:390,height:844});
  // Shared DataTable deliberately uses a horizontal scroll viewport rather than the retired card-grid table.
  const mobileUserScroll=usersTable.locator('..');
  assert.equal(await mobileUserScroll.evaluate(el=>el.scrollWidth>el.clientWidth),true,'Mobile table remains horizontally scrollable');
  const overflow=await page.evaluate(()=>({width:innerWidth,documentWidth:document.documentElement.scrollWidth,wide:[...document.querySelectorAll('body *')].filter(e=>!e.closest('.table-scroll')).map(e=>({tag:e.tagName,className:String(e.className),width:e.getBoundingClientRect().width,right:e.getBoundingClientRect().right,scrollWidth:e.scrollWidth})).filter(e=>e.right>innerWidth+2&&e.width>0).slice(0,25)}));
  assert.ok(overflow.documentWidth<=overflow.width+2,'Table must not overflow the page: '+JSON.stringify(overflow));
  assert.equal(await qaRow.locator('td[data-label="Department"]').innerText(),'QA Unit');
  assert.equal(await qaRow.locator('td[data-label="Status"]').getByText('Aktif',{exact:true}).count(),1);
  await capture('administration-mobile');
  if(desktopViewport)await page.setViewportSize(desktopViewport);
  await settingsTabs.getByRole('tab',{name:'Master',exact:true}).click();
  const masterTabs=page.getByRole('tablist',{name:'Jenis data master'});
  assert.deepEqual(await masterTabs.getByRole('tab').allTextContents(),['Target Korporat','Customer','Proyek','Riwayat Impor']);
  await masterTabs.getByRole('tab',{name:'Riwayat Impor',exact:true}).click();
  const activeFileRegion=page.getByRole('region',{name:'File aktif',exact:true});
  await page.getByRole('region',{name:'Riwayat unggahan',exact:true}).getByText('Belum ada riwayat unggahan.',{exact:true}).waitFor();
  assert.equal(await activeFileRegion.getByRole('button',{name:'Unduh Excel asli'}).count(),0);
  await settingsTabs.getByRole('tab',{name:'Pengguna',exact:true}).click();
  const unitRegion=page.getByRole('region',{name:'Department',exact:true});
  assert.equal(await page.getByRole('heading',{name:'Unit pengguna',exact:true}).count(),0,'The assignment control is now in Akun & akses');
  await unitRegion.getByRole('combobox',{name:'Baris per halaman',exact:true}).waitFor();
  assert.equal(await unitRegion.getByRole('combobox',{name:'Baris per halaman',exact:true}).inputValue(),'10');
  assert.equal(await unitRegion.locator('tbody tr').count(),10);
  await unitRegion.getByRole('button',{name:'Halaman berikutnya',exact:true}).click();
  assert.equal(await unitRegion.locator('tbody tr').count(),2);
  await unitRegion.getByRole('combobox',{name:'Baris per halaman',exact:true}).selectOption('25');
  assert.equal(await unitRegion.locator('tbody tr').count(),12);
  await unitRegion.getByRole('button',{name:'Edit Pagination Unit 10',exact:true}).waitFor();
  await unitRegion.getByRole('button',{name:'Urutkan menurut Nama',exact:true}).click();
  assert.equal(await unitRegion.locator('tbody tr').first().locator('td[data-label="Nama"]').innerText(),'Pagination Unit 01');
  await unitRegion.getByRole('searchbox',{name:'Cari Department'}).fill('Pagination Unit 10');
  await unitRegion.getByRole('button',{name:'Edit Pagination Unit 10',exact:true}).waitFor();
  assert.equal(await unitRegion.locator('tbody tr').count(),1);
  await unitRegion.getByRole('searchbox',{name:'Cari Department'}).fill('');
  // v133: a saved master change refreshes the project catalog immediately,
  // while the user is still on the settings page.
  async function renameMasterUnit(previous,next){
    await unitRegion.getByRole('button',{name:'Edit '+previous,exact:true}).click();
    const editor=page.getByRole('dialog',{name:'Edit Department',exact:true});
    await editor.locator('input[name=name]').fill(next);
    const refreshed=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/v1/projects/catalog'&&r.request().method()==='GET'&&r.ok());
    await editor.getByRole('button',{name:'Simpan',exact:true}).click();
    await editor.waitFor({state:'hidden'});
    await refreshed;
    await unitRegion.getByRole('button',{name:'Edit '+next,exact:true}).waitFor();
  }
  await renameMasterUnit('Pagination Unit 10','Pagination Unit 10 QA');
  await renameMasterUnit('Pagination Unit 10 QA','Pagination Unit 10');
  await settingsTabs.getByRole('tab',{name:'Master',exact:true}).click();
  await masterTabs.getByRole('tab',{name:'Target Korporat',exact:true}).click();
  await page.getByRole('button',{name:'Tambah Tahun',exact:true}).click();
  const targetForm=page.getByRole('dialog',{name:'Tambah target korporat'});
  assert.equal(await targetForm.getByRole('checkbox',{name:'Atur bobot bulanan per kuartal'}).count(),0);
  assert.equal(await targetForm.locator('input[name^="month-"]').count(),0);
  await targetForm.locator('input[name=year]').fill('2027');
  await targetForm.locator('input[name=amount]').fill('120000000');
  for(let i=0;i<4;i++)await targetForm.locator('input[name=quarter-'+i+']').fill('25');
  await targetForm.getByRole('button',{name:'Simpan',exact:true}).click();
  const targetRegion=page.getByRole('region',{name:'Target korporat',exact:true});
  await targetRegion.getByRole('combobox',{name:'Baris per halaman',exact:true}).waitFor();
  assert.equal(await targetRegion.getByRole('combobox',{name:'Baris per halaman',exact:true}).inputValue(),'10');
  assert.equal(await targetRegion.locator('tbody tr').count(),10);
  await targetRegion.getByRole('combobox',{name:'Baris per halaman',exact:true}).selectOption('25');
  await page.getByRole('button',{name:'Ubah target 2027'}).waitFor();
  assert.equal(await targetRegion.locator('tbody tr').count(),11);
  await targetRegion.getByRole('button',{name:'Urutkan menurut Tahun',exact:true}).click();
  assert.equal(await targetRegion.locator('tbody tr').first().locator('td[data-label="Tahun"]').innerText(),'2000');
  await targetRegion.getByRole('button',{name:'Ubah target 2000',exact:true}).click();
  const editTarget=page.getByRole('dialog',{name:'Ubah target 2000'});
  await editTarget.waitFor();
  assert.equal(await editTarget.getByRole('checkbox',{name:'Atur bobot bulanan per kuartal'}).count(),0);
  assert.equal(await editTarget.locator('input[name^="month-"]').count(),0);
  assert.equal(await editTarget.locator('input[name=amount]').inputValue(),'1.000.000');
  await editTarget.locator('input[name=amount]').fill('2000000');
  await editTarget.locator('input[name=quarter-0]').fill('40');
  await editTarget.locator('input[name=quarter-1]').fill('10');
  await editTarget.getByRole('button',{name:'Simpan',exact:true}).click();
  await editTarget.waitFor({state:'hidden'});
  const editedTarget=(await pool.query('SELECT amount,weights,monthly,version FROM corporate_targets WHERE year=2000')).rows[0];
  assert.equal(editedTarget.amount,'2000000');
  assert.deepEqual(editedTarget.weights,[4000,1000,2500,2500]);
  assert.deepEqual(editedTarget.monthly,existingMonthly,'C336 must preserve the stored monthly allocation');
  assert.equal(editedTarget.version,2);
  assert.equal((await pool.query('SELECT monthly FROM corporate_targets WHERE year=2027')).rows[0].monthly,null);
  await targetRegion.getByRole('searchbox',{name:'Cari tahun'}).fill('2027');
  assert.equal(await targetRegion.locator('tbody tr').count(),1);
  await pool.query('DELETE FROM corporate_targets WHERE year BETWEEN 2000 AND 2009');
  await page.getByRole('button',{name:'Dashboard',exact:true}).first().click();
  const targetSummary=page.getByRole('region',{name:'Target pendapatan korporat'});
  await targetSummary.getByLabel('Tahun target').selectOption('2027');
  await targetSummary.getByLabel('Bulan target').selectOption('6');
  await targetSummary.getByText('Target kumulatif s.d. Juni 2027',{exact:true}).locator('..').getByText('60',{exact:true}).waitFor();
  assert.equal((await pool.query('SELECT amount FROM corporate_targets WHERE year=2027')).rows[0].amount,'120000000');
  // Import a real minimal XLSX through the UI. No operational projects are created.
  const headers=['No.','No project','Nama project','Alias','Customer','Divisi','Pilar','Sub pilar','Perode awal','Perode akhir','Kontrak porsi 2027','Realisasi revenue','Jan','Feb','Mar','Apr','Mei','Jun','Jul','Agu','Sep','Okt','Nov','Des','Status proyek','Status penagihan','Kelengkapan dokumen','Sales','Pm','Department','Conclusion','Keterangan'];
  const cellRef=i=>i<26?String.fromCharCode(65+i):'A'+String.fromCharCode(65+i-26);
  const xmlRow=(n,values)=>'<row r="'+n+'">'+values.map((v,i)=>v===null?'':typeof v==='number'?'<c r="'+cellRef(i)+n+'"><v>'+v+'</v></c>':'<c r="'+cellRef(i)+n+'" t="inlineStr"><is><t>'+v+'</t></is></c>').join('')+'</row>';
  const fixture=(code,name,customer,actual)=>{const v=Array(32).fill(null);v[1]=code;v[2]=name;v[4]=customer;v[6]='IT Infrastructure';v[10]=code==='QA-W2'?5:100;v[11]=actual;v[12]=0;if(code==='QA-W2')v[13]=-2;v[18]=10;v[3]='QA Alias';v[5]=code==='QA-W2'?'QA Division B':'QA Division';v[7]=code==='QA-W2'?'QA Subpilar B':'QA Subpilar';v[24]=code==='QA-W2'?'Close':'Open';v[25]=code==='QA-W2'?'N':'Y';v[26]=code==='QA-W2'?'pks':'LKP';v[27]='QA Sales';v[28]=code==='QA-W2'?'QA PM B':'QA PM';v[29]=code==='QA-W2'?'QA Owner B':'QA Owner';v[30]=code==='QA-W2'?'Tanpa Conclusion':'QA Conclusion';v[31]='QA Keterangan';return v;};
  const xlsx=zipSync(Object.fromEntries(Object.entries({
    '[Content_Types].xml':'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>',
    '_rels/.rels':'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>',
    'xl/workbook.xml':'<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Data proyek" sheetId="1" r:id="rId1"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels':'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>',
    'xl/worksheets/sheet1.xml':'<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>'+xmlRow(1,headers)+xmlRow(2,fixture('QA-W1','Workbook QA A','Client A',20))+xmlRow(3,fixture('QA-W2','Workbook QA B','Client B',10))+'</sheetData></worksheet>'
  }).map(([k,v])=>[k,strToU8(v)])));
  const snapshot=page.getByRole('region',{name:'Snapshot portofolio keuangan'});
  async function expectPortfolioCount(rows,total){
    await snapshot.locator('.portfolio-result-scope').getByText(new RegExp('^'+rows+' dari \\d+ proyek dalam hasil(?: · .*)?$')).waitFor();
    await snapshot.getByText(new RegExp('^\\d+ dari '+total+' proyek dalam cakupan$')).waitFor();
  }
  async function assertUnifiedProjects(){
    await snapshot.getByRole('heading',{name:'Daftar proyek',exact:true}).waitFor();
    assert.equal(await snapshot.isVisible(),true);
    assert.equal(await page.getByRole('region',{name:'Daftar proyek',exact:true}).count(),0,'A ready report renders no duplicate fallback list');
    assert.equal(await page.getByRole('button',{name:'Kelola proyek operasional',exact:true}).count(),0);
    assert.equal(await page.getByRole('button',{name:'Kembali ke portofolio',exact:true}).count(),0);
    assert.equal(await page.locator('main table.data-table:visible').count(),1,'One project table serves report and current project rows');
  }
  async function switchDashboard(standard){
    await page.evaluate(useStandard=>{
      if(useStandard)sessionStorage.setItem('shockwave:dashboard-layout','standard');
      else sessionStorage.removeItem('shockwave:dashboard-layout');
    },standard);
    await page.reload();
    await page.getByRole('heading',{name:standard?'Dashboard':'Project Management',level:1,exact:true}).waitFor();
  }
  // Cover the default admin surface first, then keep the full standard dashboard contract.
  await snapshot.getByRole('heading',{name:'Project Management',level:1,exact:true}).waitFor();
  await snapshot.getByText('Belum ada snapshot workbook.',{exact:true}).waitFor();
  assert.equal(await snapshot.locator('.portfolio-empty-metrics strong').count(),4);
  await switchDashboard(true);
  const projectHeader=page.locator('.page-heading').filter({has:page.getByRole('heading',{name:'Dashboard',exact:true})});
  await snapshot.getByText('Belum ada snapshot workbook.',{exact:true}).waitFor();
  await projectHeader.getByRole('button',{name:'Ekspor Excel',exact:true}).waitFor();
  assert.equal(await projectHeader.getByRole('button',{name:'Ekspor Excel',exact:true}).isDisabled(),true);
  assert.equal(await page.getByRole('button',{name:'Unduh Excel',exact:true}).count(),0);
  await snapshot.getByRole('region',{name:'Portofolio tanpa snapshot'}).waitFor();
  for(const title of ['Pembagian target','Usia Proyek','BA per periode','Proyek per pilar dan subpilar','Status proyek','Status penagihan','Kelengkapan dokumen'])
    await snapshot.getByRole('region',{name:title,exact:true}).waitFor();
  assert.equal(await snapshot.getByRole('region',{name:'Portofolio tanpa snapshot'}).locator('.portfolio-empty-metrics strong').count(),5);
  await page.goto(origin+'/#projects');
  await page.locator('.page-heading').getByRole('button',{name:'Excel',exact:true}).click();
    await page.locator('.page-heading').getByRole('menu',{name:'Excel',exact:true}).getByRole('menuitem',{name:'Impor Excel',exact:true}).click();
  const importer=page.getByRole('dialog',{name:'Impor Excel'});
  assert.equal(await importer.getByLabel('Jenis impor',{exact:true}).inputValue(),'portfolio');
  await importer.getByLabel('Jenis impor',{exact:true}).selectOption('portfolio');
  // C331: normalized duplicate numbers must fail before save, with no persisted snapshot.
  const duplicateArchive=unzipSync(xlsx);
  duplicateArchive['xl/worksheets/sheet1.xml']=strToU8(strFromU8(duplicateArchive['xl/worksheets/sheet1.xml']).replace('QA-W2',' qa-w1 '));
  await importer.getByLabel('Pilih file .xlsx',{exact:true}).setInputFiles({name:'duplicate.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:Buffer.from(zipSync(duplicateArchive))});
  await importer.getByText(/nomor proyek duplikat/).waitFor();
  assert.equal(await importer.getByRole('button',{name:'Simpan snapshot',exact:true}).isDisabled(),true);
  assert.equal((await pool.query('SELECT count(*)::int AS n FROM portfolio_snapshots')).rows[0].n,0);
  await importer.getByLabel('Workbook snapshot').setInputFiles({name:'snapshot.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:Buffer.from(xlsx)});
  await importer.getByText(/2 baris valid/).waitFor();
  await importer.getByLabel('Bulan cutoff').selectOption('6');
  const publicationImpact=importer.getByRole('region',{name:'Dampak publikasi',exact:true});
  await publicationImpact.getByRole('heading',{name:'Pratinjau publikasi · Juni 2027 · revisi 1',exact:true}).waitFor();
  await publicationImpact.getByText('2 baru · 0 berubah · 0 keluar dari workbook aktif · 0 tetap.',{exact:true}).waitFor();
  await importer.getByRole('checkbox',{name:/Saya telah memeriksa periode/}).check();
  // The import preview contains the same project name as the persisted table.
  // Wait for the actual publish response, then the closed dialog and rendered
  // report before reading PostgreSQL. Do not mistake preview text for a save.
  const publishResponse=page.waitForResponse(response=>response.request().method()==='POST'&&new URL(response.url()).pathname==='/api/v1/projects/portfolio-snapshot/import');
  await importer.getByRole('button',{name:'Simpan snapshot',exact:true}).click();
  const published=await publishResponse;
  assert.equal(published.status(),201,await published.text());
  const publication=await published.json();
  await importer.waitFor({state:'hidden'});
  await page.getByRole('button',{name:'Dashboard',exact:true}).first().click();
  await snapshot.getByRole('button',{name:'Detail proyek QA-W1',exact:true}).waitFor();
  assert.equal(await snapshot.getByRole('region',{name:'Portofolio tanpa snapshot'}).count(),0);
  await snapshot.getByRole('heading',{name:'Daftar proyek',exact:true}).waitFor();
  await assertUnifiedProjects();
  await switchDashboard(false);
  const adminTable=snapshot.locator('#admin-dashboard-projects');
  await adminTable.getByRole('heading',{name:'Data proyek',exact:true}).waitFor();
  await adminTable.getByRole('button',{name:'Detail proyek QA-W2',exact:true}).waitFor();
  await adminTable.getByRole('button',{name:'Urutkan menurut Desc',exact:true}).waitFor();
  await capture('dashboard-super-admin');
  const trigger=adminTable.getByRole('button',{name:'Ekspor Excel',exact:true});
  assert.equal(await trigger.count(),1);
  assert.equal(await adminTable.locator('.project-table-sort').count(),0,'Header sorting remains without duplicate sort panel');
  assert.equal(await adminTable.locator('th').filter({hasText:'Alias'}).count(),0,'Alias is hidden by default');
  const [allColumnsFile]=await Promise.all([page.waitForEvent('download'),trigger.click()]);
  const allColumnsArchive=unzipSync(await buffer(await allColumnsFile.createReadStream()));
  const shared=strFromU8(allColumnsArchive['xl/sharedStrings.xml']);
  for(const value of ['Workbook QA A','Workbook QA B','Desc','Stat Opr'])assert.ok(shared.includes(value),'Single export contains '+value);
  assert.ok(!shared.includes('>Alias<')&&!shared.includes('QA Alias'),'Dashboard export omits retired Alias; historical source export stays unchanged');
  assert.ok(!shared.includes('>Jan<'),'Hidden monthly columns are excluded from the selected-column export.');
  assert.equal(await page.getByRole('menuitem',{name:'Workbook laporan lengkap',exact:true}).count(),0);
  await switchDashboard(true);
  await snapshot.getByRole('button',{name:'Detail proyek QA-W2',exact:true}).waitFor();
  // Reports without operational integration are still readable by administrators.
  assert.equal((await pool.query('SELECT count(*)::int AS n FROM projects')).rows[0].n,0);
  await snapshot.getByRole('button',{name:'Detail proyek QA-W2',exact:true}).click();
  const unlinkedDetail=page.getByRole('dialog',{name:'Detail proyek',exact:true});
  const invoices=unlinkedDetail.getByRole('table',{name:'Rincian invoice bulanan 2027',exact:true});
  assert.equal(await invoices.locator('tbody tr').count(),12);
  const february=invoices.getByRole('row',{name:/^Februari /});
  assert.equal(await february.getByRole('cell').innerText(),'-2');
  await unlinkedDetail.getByRole('button',{name:'Tutup',exact:true}).last().click();
  const [unlinkedExport]=await Promise.all([
    page.waitForEvent('download'),
    projectHeader.getByRole('button',{name:'Ekspor Excel',exact:true}).click(),
  ]);
  const exportedRows=unzipSync(await buffer(await unlinkedExport.createReadStream()));
  for(const name of ['Workbook QA A','Workbook QA B']){
    assert.ok(strFromU8(exportedRows['xl/sharedStrings.xml']).includes(name));
  }
  // Sites v133 quick chips normalize Open/Close and use the same dashboard scope.
  const quickStatus=snapshot.getByRole('group',{name:'Status portofolio',exact:true});
  await quickStatus.getByRole('button',{name:/^Aktif/}).click();
  await snapshot.getByRole('button',{name:'Detail proyek QA-W2',exact:true}).waitFor({state:'hidden'});
  await snapshot.getByRole('button',{name:'Detail proyek QA-W1',exact:true}).waitFor();
  await snapshot.getByRole('button',{name:'Reset filter portofolio',exact:true}).click();
  await snapshot.getByRole('button',{name:'Detail proyek QA-W2',exact:true}).waitFor();
  const globalSearch=snapshot.getByRole('searchbox',{name:'Cari proyek portofolio',exact:true});
  await globalSearch.fill('qa-w2');
  await snapshot.getByRole('button',{name:'Detail proyek QA-W1',exact:true}).waitFor({state:'hidden'});
  await snapshot.getByRole('button',{name:'Detail proyek QA-W2',exact:true}).waitFor();
  await snapshot.locator('.portfolio-multi-options').getByRole('checkbox',{name:/^Workbook QA B/}).check();
  await globalSearch.fill('different text');
  await globalSearch.press('Escape');
  assert.equal(await globalSearch.inputValue(),'different text','Escape closes project choices without clearing the typed query');
  assert.equal(await globalSearch.getAttribute('aria-expanded'),'false');
  await snapshot.getByRole('button',{name:'Detail proyek QA-W2',exact:true}).waitFor();
  assert.equal(await snapshot.getByRole('button',{name:'Detail proyek QA-W1',exact:true}).count(),0);
  await snapshot.getByRole('button',{name:'Reset filter portofolio',exact:true}).click();
  await globalSearch.fill('Client A');
  await globalSearch.press('Escape');
  assert.equal(await globalSearch.inputValue(),'Client A','Escape preserves the active dashboard search');
  assert.equal(await globalSearch.getAttribute('aria-expanded'),'false');
  await snapshot.getByRole('button',{name:'Detail proyek QA-W2',exact:true}).waitFor({state:'hidden'});
  await snapshot.getByRole('button',{name:'Detail proyek QA-W1',exact:true}).waitFor();
  await snapshot.getByRole('button',{name:'Reset filter portofolio',exact:true}).click();
  const originals=await pool.query("SELECT snapshot_id,name FROM portfolio_snapshot_files WHERE snapshot_id=$1",[publication.snapshot.id]);
  assert.equal(originals.rowCount,1,'Successful import must persist exactly one original workbook');
  assert.equal(originals.rows[0].name,'snapshot.xlsx');
  const originalId=originals.rows[0].snapshot_id;
  const originalResponse=await page.request.get(origin+'/api/v1/projects/master-project-history/'+originalId+'/file');
  assert.equal(originalResponse.status(),200);
  assert.deepEqual(await originalResponse.body(),Buffer.from(xlsx));
  await page.getByRole('button',{name:'Pengaturan',exact:true}).first().click();
  await settingsTabs.getByRole('tab',{name:'Master',exact:true}).click();
  await masterTabs.getByRole('tab',{name:'Riwayat Impor',exact:true}).click();
  await activeFileRegion.getByText('snapshot.xlsx',{exact:true}).waitFor();
  await page.getByRole('region',{name:'Riwayat unggahan',exact:true}).getByText('Aktif',{exact:true}).waitFor();
  const originalDownload=page.waitForEvent('download');
  await activeFileRegion.getByRole('button',{name:'Unduh Excel asli',exact:true}).click();
  const originalFile=await originalDownload;
  assert.equal(originalFile.suggestedFilename(),'snapshot.xlsx');
  assert.deepEqual(await buffer(await originalFile.createReadStream()),Buffer.from(xlsx));
  await page.getByRole('button',{name:'Dashboard',exact:true}).first().click();
  await snapshot.getByText('Workbook QA A',{exact:true}).waitFor();
  assert.equal(await snapshot.getByLabel('Periode snapshot',{exact:true}).count(),0);
  const portfolioSummary=snapshot.getByRole('region',{name:'Ringkasan 2027',exact:true});
  await portfolioSummary.getByText('Seluruh portofolio · Skala 10⁶',{exact:true}).waitFor();
  await portfolioSummary.getByText('50%',{exact:true}).waitFor();
  const metric=label=>label.startsWith('Realisasi s.d.')
    ?portfolioSummary.locator('.revenue-main').filter({has:page.getByText(label,{exact:true})}).locator('.hero-number')
    :portfolioSummary.locator('.overview-stat').filter({has:page.getByText(label,{exact:true})}).locator('strong');
  assert.equal(await metric('Nilai kontrak untuk 2027').innerText(),'105');
  assert.equal(await metric('Target korporat').innerText(),'120');
  assert.equal(await metric('Capaian target periode').innerText(),'50%');
  await portfolioSummary.getByText('Capaian tahunan 25%',{exact:true}).waitFor();
  assert.equal(await metric('Realisasi s.d. Juni 2027').innerText(),'30');
  assert.equal(await metric('BA yang dikejar').innerText(),'80');
  await portfolioSummary.getByRole('group',{name:'Realisasi per pilar dalam cakupan'}).getByText('30',{exact:true}).waitFor();
  // G2: risk chart includes only positive balances, retaining exact snapshot amounts.
  const riskChart=snapshot.getByRole('region',{name:'Usia Proyek'});
  const otherRisk=riskChart.getByRole('button',{name:'Risiko Kosong',exact:true});
  await otherRisk.waitFor();
  assert.equal(await otherRisk.locator('b').innerText(),'80');
  assert.match(await otherRisk.innerText(),/100% · 1 proyek/);
  assert.equal(await riskChart.getByRole('button',{name:'Risiko Hijau',exact:true}).isDisabled(),true);
  await otherRisk.click();
  assert.equal(await otherRisk.getAttribute('aria-pressed'),'true');
  await expectPortfolioCount(1,2);
  assert.equal(await metric('Realisasi s.d. Juni 2027').innerText(),'20');
  await portfolioSummary.getByText('Capaian tahunan 25%',{exact:true}).waitFor();
  assert.equal(await snapshot.getByRole('button',{name:'Detail proyek QA-W2',exact:true}).count(),0);
  await riskChart.scrollIntoViewIfNeeded();
  await capture('G2-collection-risk');
  await otherRisk.click();
  await expectPortfolioCount(2,2);
  await portfolioSummary.getByText('Capaian tahunan 25%',{exact:true}).waitFor();
  assert.equal(await snapshot.getByRole('region',{name:'Invoice bulanan workbook',exact:true}).count(),0);
  // G2.3: project counts and parent-relative subpillar proportions.
  const pillarChart=snapshot.getByRole('region',{name:'Proyek per pilar dan subpilar',exact:true});
  const pillarChoice=name=>pillarChart.getByRole('button',{name,exact:true});
  const infraChoice=pillarChoice('IT Infrastructure'),subA=pillarChoice('IT Infrastructure · QA Subpilar'),subB=pillarChoice('IT Infrastructure · QA Subpilar B');
  assert.equal(await infraChoice.locator('strong').innerText(),'2 · 100%');
  assert.equal(await subA.locator('strong').innerText(),'1 · 50%');
  assert.equal(await subB.locator('strong').innerText(),'1 · 50%');
  assert.equal(await pillarChoice('Managed Services').isDisabled(),true);
  await infraChoice.click();
  assert.equal(await infraChoice.getAttribute('aria-pressed'),'true');
  await portfolioSummary.getByText('Capaian tahunan 25%',{exact:true}).waitFor();
  await subB.click();
  assert.equal(await infraChoice.getAttribute('aria-pressed'),'false');
  assert.equal(await subB.getAttribute('aria-pressed'),'true');
  await expectPortfolioCount(1,2);
  assert.equal(await metric('Realisasi s.d. Juni 2027').innerText(),'10');
  assert.equal(await snapshot.getByRole('button',{name:'Detail proyek QA-W1',exact:true}).count(),0);
  const pillarDownload=page.waitForEvent('download');
  await projectHeader.getByRole('button',{name:'Ekspor Excel',exact:true}).click();
  const pillarXml=unzipSync(await buffer(await (await pillarDownload).createReadStream()));
  assert.match(strFromU8(pillarXml['xl/sharedStrings.xml']),/Workbook QA B/);
  assert.doesNotMatch(strFromU8(pillarXml['xl/sharedStrings.xml']),/Workbook QA A/);
  await snapshot.getByRole('complementary',{name:'Filter aktif portofolio'}).getByRole('button',{name:'Lepas IT Infrastructure · QA Subpilar B',exact:true}).click();
  await expectPortfolioCount(2,2);
  await subA.click();
  await otherRisk.click();
  assert.equal(await subA.getAttribute('aria-pressed'),'false');
  await subA.click();
  assert.equal(await otherRisk.getAttribute('aria-pressed'),'false');
  await subA.click();
  await expectPortfolioCount(2,2);
  await portfolioSummary.getByText('Capaian tahunan 25%',{exact:true}).waitFor();
  await capture('G2.3-pillar-composition-desktop');
  const pillarViewport=page.viewportSize();
  try{
    await page.setViewportSize({width:390,height:844});
    assert.equal(await pillarChart.locator('.portfolio-card-grid').evaluate(el=>getComputedStyle(el).gridTemplateColumns.split(' ').length),1);
    await capture('G2.3-pillar-composition-mobile');
  } finally { if (pillarViewport) await page.setViewportSize(pillarViewport); }
  // G2.4: workbook status composition and single active chart drill.
  const operationalChart=snapshot.getByRole('region',{name:'Status operasional',exact:true});
  const statusChoice=name=>operationalChart.getByRole('button',{name,exact:true});
  const activeStatus=statusChoice('Status proyek · Aktif'),billingNo=statusChoice('Status penagihan · Tidak'),docsPKS=statusChoice('Kelengkapan dokumen · PKS');
  for(const choice of [activeStatus,billingNo,docsPKS,statusChoice('Status proyek · Selesai'),statusChoice('Status penagihan · Ya'),statusChoice('Kelengkapan dokumen · Lengkap')])assert.equal(await choice.locator('strong').innerText(),'1 · 50%');
  assert.deepEqual(await operationalChart.locator('.portfolio-operational-kpi strong').allTextContents(),['50%','50%','50%']);
  assert.equal(await statusChoice('Kelengkapan dokumen · SPK').isDisabled(),true);
  await billingNo.click();
  await expectPortfolioCount(1,2);
  assert.equal(await metric('Realisasi s.d. Juni 2027').innerText(),'10');
  await portfolioSummary.getByText('Capaian tahunan 25%',{exact:true}).waitFor();
  const statusDownload=page.waitForEvent('download');
  await projectHeader.getByRole('button',{name:'Ekspor Excel',exact:true}).click();
  const statusXml=unzipSync(await buffer(await (await statusDownload).createReadStream()));
  assert.match(strFromU8(statusXml['xl/sharedStrings.xml']),/Workbook QA B/);
  assert.doesNotMatch(strFromU8(statusXml['xl/sharedStrings.xml']),/Workbook QA A/);
  await activeStatus.click();
  assert.equal(await billingNo.getAttribute('aria-pressed'),'false');
  assert.equal(await metric('Realisasi s.d. Juni 2027').innerText(),'20');
  await docsPKS.click();
  assert.equal(await activeStatus.getAttribute('aria-pressed'),'false');
  await subA.click();
  assert.equal(await docsPKS.getAttribute('aria-pressed'),'false');
  await billingNo.click();
  assert.equal(await subA.getAttribute('aria-pressed'),'false');
  await otherRisk.click();
  assert.equal(await activeStatus.getAttribute('aria-pressed'),'false');
  await activeStatus.click();
  assert.equal(await otherRisk.getAttribute('aria-pressed'),'false');
  await snapshot.getByRole('complementary',{name:'Filter aktif portofolio'}).getByRole('button',{name:'Lepas Status proyek · Aktif',exact:true}).click();
  await expectPortfolioCount(2,2);
  await portfolioSummary.getByText('Capaian tahunan 25%',{exact:true}).waitFor();
  await capture('G2.4-operational-status-desktop');
  const statusViewport=page.viewportSize();
  try{
    await page.setViewportSize({width:390,height:844});
    assert.equal(await operationalChart.locator('.portfolio-card-grid').evaluate(el=>getComputedStyle(el).gridTemplateColumns.split(' ').length),1);
    await capture('G2.4-operational-status-mobile');
  } finally { if (statusViewport) await page.setViewportSize(statusViewport); }
  // C362: neutral fallback is readable and Conclusion text remains present.
  const bauRow=snapshot.getByRole('row').filter({has: page.getByRole('button',{name:'Detail proyek QA-W2',exact:true})});
  assert.match(await bauRow.getAttribute('class'),/snapshot-conclusion-green/);
  await bauRow.getByRole('cell',{name:'Hijau',exact:true}).waitFor();
  const unknownRow=snapshot.getByRole('row').filter({has: page.getByRole('button',{name:'Detail proyek QA-W1',exact:true})});
  assert.match(await unknownRow.getAttribute('class'),/snapshot-conclusion-neutral/);
  await unknownRow.getByRole('cell',{name:'—',exact:true}).first().waitFor();
  // C361 v133: searchable columns, per-user persistence, reset, unchanged scope.
  const columnButton=snapshot.getByRole('button',{name:'Atur kolom',exact:true});
  await columnButton.click();
  const columnSearch=page.getByRole('searchbox',{name:'Cari Atur kolom',exact:true});
  const columnOptions=page.locator('.portfolio-multi-options');
  await columnSearch.fill('KONTRAK');
  assert.equal(await columnOptions.getByRole('checkbox',{name:'Alias',exact:true}).count(),0);
  await columnOptions.getByRole('checkbox',{name:'Kontrak porsi 2027',exact:true}).uncheck();
  assert.equal(await snapshot.getByRole('button',{name:'Urutkan menurut Kontrak porsi 2027',exact:true}).count(),0);
  assert.equal(await snapshot.getByRole('button',{name:'Urutkan menurut Nomor proyek',exact:true}).count(),1);
  assert.equal(await metric('Nilai kontrak untuk 2027').innerText(),'105');
  await snapshot.getByRole('button',{name:'Detail proyek QA-W1',exact:true}).waitFor();
  await columnSearch.fill('invoice bulanan');
  assert.equal(await columnOptions.getByRole('checkbox').count(),13);
  await columnOptions.getByRole('checkbox',{name:'Pilih semua hasil',exact:true}).uncheck();
  assert.equal(await snapshot.locator('.data-table').getByRole('button',{name:'Urutkan menurut Jan',exact:true}).count(),0);
  await columnSearch.press('Escape');
  await page.reload();
  await snapshot.getByRole('button',{name:'Detail proyek QA-W1',exact:true}).waitFor();
  assert.equal(await snapshot.getByRole('button',{name:'Urutkan menurut Kontrak porsi 2027',exact:true}).count(),0);
  assert.equal(await snapshot.locator('.data-table').getByRole('button',{name:'Urutkan menurut Jan',exact:true}).count(),0);
  const savedColumnPrefs=await page.evaluate(()=>Object.keys(localStorage).filter(key=>key.startsWith('shockwave:snapshot-columns:')).map(key=>JSON.parse(localStorage.getItem(key))));
  assert.equal(savedColumnPrefs.length,1);
  assert.ok(savedColumnPrefs[0].includes('contract')&&savedColumnPrefs[0].includes('invoice-0'));
  await columnButton.click();
  await page.getByRole('button',{name:'Kembalikan kolom default',exact:true}).click();
  await snapshot.getByRole('button',{name:'Urutkan menurut Kontrak porsi 2027',exact:true}).waitFor();
  await snapshot.locator('.data-table').getByRole('button',{name:'Urutkan menurut Jan',exact:true}).waitFor();
  await page.getByRole('button',{name:'Kembalikan kolom default',exact:true}).press('Escape');
  await columnOptions.waitFor({state:'hidden'});
  // Sites screenshot: one panel, three pillar labels, and four primary metrics including contract value.
  assert.equal(await portfolioSummary.locator('.overview-stats [data-portfolio-metric]').count(),4);
  const pillarComposition=portfolioSummary.getByRole('group',{name:'Realisasi per pilar dalam cakupan'});
  assert.equal(await pillarComposition.locator(':scope > div').count(),3);
  assert.equal(await pillarComposition.locator(':scope > div').filter({hasText:'IT Infrastructure'}).locator('strong').innerText(),'30');
  assert.equal(await pillarComposition.locator(':scope > div').filter({hasText:'Managed Services'}).locator('strong').innerText(),'—');
  const quickPillar=snapshot.getByRole('group',{name:'Pilar portofolio',exact:true});
  await quickPillar.getByRole('button',{name:'IT Infrastructure',exact:true}).click();
  assert.equal(await pillarComposition.locator(':scope > div').count(),1,'Only selected pillar is displayed');
  await snapshot.getByRole('button',{name:'Reset filter portofolio',exact:true}).click();
  assert.equal(await pillarComposition.locator(':scope > div').count(),3);
  assert.equal(await portfolioSummary.getByText('Data demo',{exact:true}).count(),0);
  // C358: interact with the real searchable multi-select, never hidden native selects.
  const filterTrigger=label=>snapshot.getByRole('button',{name:new RegExp('^'+label+' ')});
  const filterList=page.locator('.portfolio-multi-options');
  const filterSearch=label=>page.getByRole('searchbox',{name:'Cari '+label,exact:true});
  const advancedToggle=snapshot.getByRole('button',{name:/^Filter lanjutan/});
  assert.equal(await advancedToggle.getAttribute('aria-expanded'),'false','Advanced filters start collapsed');
  async function chooseFilter(label,values){
    if(label==='ID proyek'){
      const dock=snapshot.getByRole('complementary',{name:'Filter aktif portofolio'});
      const picks=dock.getByRole('button',{name:/^Lepas ID proyek: /});
      while(await picks.count())await picks.first().click();
      for(const code of values){
        await globalSearch.fill(code);
        await snapshot.locator('.portfolio-multi-options').getByRole('checkbox',{name:new RegExp(code+'$')}).check();
      }
      await globalSearch.fill('');
      await globalSearch.press('Escape');
      return;
    }
    if(await advancedToggle.getAttribute('aria-expanded')==='false')await advancedToggle.click();
    await filterTrigger(label).click();
    const list=filterList;
    await list.waitFor();
    const picked=list.getByRole('checkbox',{name:/^(?!Pilih semua)/,checked:true});
    while(await picked.count())await picked.first().uncheck();
    for(const value of values){
      const option=list.getByRole('checkbox',{name:value,exact:true});
      await option.check();
    }
    await filterSearch(label).press('Escape');
    await list.waitFor({state:'hidden'});
  }
  // G2.5: one drill state, explicit result scope and manual filter reset.
  const periodChart=snapshot.getByRole('region',{name:'BA per periode',exact:true});
  const previousPeriodChoice=periodChart.getByRole('button',{name:'BA · Bulan ini (Februari)',exact:true});
  const currentPeriodChoice=periodChart.getByRole('button',{name:'BA · Sampai dengan Desember 2027',exact:true});
  const resultScope=snapshot.locator('.portfolio-result-scope');
  assert.equal(await periodChart.getByRole('button').count(),2);
  assert.equal(await previousPeriodChoice.locator('strong').innerText(),'-2');
  assert.equal(await currentPeriodChoice.locator('strong').innerText(),'18');
  const trackStarts=await periodChart.locator('.portfolio-track').evaluateAll(tracks=>tracks.map(track=>track.getBoundingClientRect().left));
  assert.equal(trackStarts[0],trackStarts[1]);
  await previousPeriodChoice.click();
  assert.equal(await previousPeriodChoice.getAttribute('aria-pressed'),'true');
  const resultHeading=snapshot.getByRole('heading',{name:'Daftar proyek',exact:true});
  assert.equal(await resultHeading.evaluate(el=>document.activeElement===el),true,'Chart selection must focus the filtered workbook results, as in Sites v133');
  await resultScope.getByText('1 dari 2 proyek dalam hasil · BA · Bulan ini (Februari)',{exact:true}).waitFor();
  const workbookScroller=snapshot.locator('.portfolio-workbook-list .table-sticky');
  const workbookNameHeader=workbookScroller.locator('th.col-project');
  assert.equal(await workbookNameHeader.evaluate(el=>getComputedStyle(el).position),'sticky');
  assert.equal(await workbookScroller.locator('td.col-project').first().evaluate(el=>getComputedStyle(el).position),'sticky');
  assert.equal(await workbookScroller.evaluate(el=>el.scrollWidth>el.clientWidth),true,'Workbook table must scroll inside its own container');
  assert.equal(await metric('Realisasi s.d. Juni 2027').innerText(),'10');
  await resultScope.getByRole('button',{name:'Hapus filter grafik BA · Bulan ini (Februari)',exact:true}).click();
  await resultScope.getByText('2 dari 2 proyek dalam hasil',{exact:true}).waitFor();
  await currentPeriodChoice.click();
  await chooseFilter('ID proyek',['QA-W1']);
  assert.equal(await currentPeriodChoice.getAttribute('aria-pressed'),'false');
  await resultScope.getByText('1 dari 1 proyek dalam hasil',{exact:true}).waitFor();
  assert.equal(await resultScope.getByRole('button').count(),0);
  await otherRisk.click();
  await resultScope.getByText('1 dari 1 proyek dalam hasil · Risiko · Kosong',{exact:true}).waitFor();
  await snapshot.getByRole('complementary',{name:'Filter aktif portofolio'}).getByRole('button',{name:'Lepas ID proyek: Workbook QA A',exact:true}).click();
  assert.equal(await otherRisk.getAttribute('aria-pressed'),'false');
  await resultScope.getByText('2 dari 2 proyek dalam hasil',{exact:true}).waitFor();
  await previousPeriodChoice.click();
  await currentPeriodChoice.click();
  assert.equal(await previousPeriodChoice.getAttribute('aria-pressed'),'false');
  assert.equal(await currentPeriodChoice.getAttribute('aria-pressed'),'true');
  await capture('G2.5-chart-result-scope');
  await snapshot.getByRole('button',{name:'Reset filter portofolio',exact:true}).click();
  await resultScope.getByText('2 dari 2 proyek dalam hasil',{exact:true}).waitFor();
  await portfolioSummary.getByText('Capaian tahunan 25%',{exact:true}).waitFor();
  // G2.6: target allocation and responsive dashboard geometry in both themes.
  const allocation=snapshot.getByRole('region',{name:'Pembagian target 2027',exact:true});
  assert.deepEqual(await allocation.getByRole('list',{name:'Nominal target per kuartal'}).locator('li strong').allTextContents(),Array(4).fill('30'));
  assert.equal(await allocation.locator('.portfolio-target-marker').innerText(),'Juni · 50%');
  assert.deepEqual(await allocation.locator('.portfolio-target-results dd').allTextContents(),['60','30','50%']);
  await otherRisk.click();
  assert.deepEqual(await allocation.locator('.portfolio-target-results dd').allTextContents(),['60','30','50%']);
  await otherRisk.click();
  await chooseFilter('ID proyek',['QA-W1']);
  await portfolioSummary.getByRole('list',{name:'Filter ringkasan aktif'}).getByText('ID proyek: Workbook QA A',{exact:true}).waitFor();
  await snapshot.getByRole('button',{name:'Reset filter portofolio',exact:true}).click();
  assert.equal(await portfolioSummary.getByRole('list',{name:'Filter ringkasan aktif'}).count(),0);
  // PR74: source/cohort reconciliation remains available on demand without
  // occupying the full dashboard above the KPI summary.
  const reportContext=snapshot.locator('details.snapshot-report-context');
  assert.equal(await reportContext.evaluate(el=>el.open),false);
  await reportContext.locator('summary').click();
  await reportContext.getByText('Cakupan yang dapat diakses:',{exact:false}).waitFor();
  await reportContext.locator('summary').click();
  assert.equal(await reportContext.evaluate(el=>el.open),false);
  if(await advancedToggle.getAttribute('aria-expanded')==='true')await advancedToggle.click();
  const visualViewport=page.viewportSize();
  const visualTheme=await page.locator('html').getAttribute('data-theme');
  try{
    for(const theme of ['light','dark']){
      await page.locator('html').evaluate((el,t)=>el.setAttribute('data-theme',t),theme);
      for(const width of [1440,1024,768,390]){
        await page.setViewportSize({width,height:900});
        const geometry=await snapshot.locator('.snapshot-dashboard-charts').evaluate(el=>{
          const rect=el.getBoundingClientRect();
          return {width:rect.width,scrollWidth:el.scrollWidth,clientWidth:el.clientWidth,sections:[...el.children].map(section=>{
            const r=section.getBoundingClientRect();
            return {name:section.getAttribute('aria-label'),left:r.left,right:r.right,scrollWidth:section.scrollWidth,clientWidth:section.clientWidth};
          }),left:rect.left,right:rect.right};
        });
        assert.equal(geometry.sections.length,5);
        assert.ok(geometry.scrollWidth<=geometry.clientWidth+2,JSON.stringify(geometry));
        // PR74: the financial summary must not overflow or clip any KPI
        // on desktop/tablet/mobile, in either the light or dark theme.
        const summaryGeometry=await portfolioSummary.evaluate(el=>{
          const summary=el.getBoundingClientRect();
          const cards=[...el.querySelectorAll('.overview-stat')].map(card=>{
            const box=card.getBoundingClientRect();
            const value=card.querySelector('strong')?.getBoundingClientRect();
            return {left:box.left,right:box.right,top:box.top,bottom:box.bottom,
              valueLeft:value?.left??box.left,valueRight:value?.right??box.right,
              scrollWidth:card.scrollWidth,clientWidth:card.clientWidth};
          });
          return {left:summary.left,right:summary.right,scrollWidth:el.scrollWidth,
            clientWidth:el.clientWidth,cards};
        });
        assert.equal(summaryGeometry.cards.length,4);
        assert.ok(summaryGeometry.scrollWidth<=summaryGeometry.clientWidth+2,JSON.stringify(summaryGeometry));
        for(const card of summaryGeometry.cards){
          assert.ok(card.left>=summaryGeometry.left-1&&card.right<=summaryGeometry.right+1,JSON.stringify(summaryGeometry));
          assert.ok(card.scrollWidth<=card.clientWidth+2,JSON.stringify(card));
        }
        if(width===390){
          // Two rows or more; never squeeze four KPI columns on a phone.
          assert.ok(summaryGeometry.cards[2].top>=summaryGeometry.cards[0].bottom-1,JSON.stringify(summaryGeometry));
        }
        for(const section of geometry.sections){
          assert.ok(section.left>=geometry.left-1&&section.right<=geometry.right+1,JSON.stringify(section));
          assert.ok(section.scrollWidth<=section.clientWidth+2,JSON.stringify(section));
        }
        const colors=await allocation.evaluate(el=>({panel:getComputedStyle(el).backgroundColor,ink:getComputedStyle(el.querySelector('h3')).color}));
        assert.notEqual(colors.panel,colors.ink);
        if(width===390){
          assert.equal(await allocation.locator('.portfolio-target-legend').evaluate(el=>getComputedStyle(el).gridTemplateColumns.split(' ').length),2);
        }
        if(evidence)await snapshot.locator('.snapshot-dashboard-charts').screenshot({path:resolve(evidence,'G2.6-'+theme+'-'+width+'.png'),animations:'disabled'});
      }
    }
  }finally{
    await page.locator('html').evaluate((el,t)=>t===null?el.removeAttribute('data-theme'):el.setAttribute('data-theme',t),visualTheme);
    if(visualViewport)await page.setViewportSize(visualViewport);
  }
  assert.equal(await advancedToggle.getAttribute('aria-expanded'),'false');
  await advancedToggle.click();
  const expectedFilterGroups=['Informasi proyek','Status dan risiko','Department dan penanggung jawab'];
  for(const name of expectedFilterGroups)await snapshot.getByRole('group',{name,exact:true}).waitFor({state:'visible'});
  const advancedGroups=snapshot.locator('.portfolio-filter-grid fieldset.portfolio-filter-section');
  assert.equal(await advancedGroups.count(),expectedFilterGroups.length);
  assert.deepEqual(await advancedGroups.locator('legend').allTextContents(),expectedFilterGroups,'Advanced dashboard filters retain all three ordered groups');
  await chooseFilter('Project Manager',['QA PM B']);
  await chooseFilter('Divisi',['QA Division']);
  assert.equal(await filterTrigger('Project Manager').innerText(),'Semua');
  await filterTrigger('Project Manager').click();
  assert.equal(await filterList.getByRole('checkbox',{name:'QA PM B',exact:true}).count(),0);
  await filterSearch('Project Manager').press('Escape');
  await chooseFilter('Sales',['QA Sales']);
  await chooseFilter('Department pemegang proyek',['QA Owner']);
  assert.equal(await filterTrigger('Sales').count(),0);
  await expectPortfolioCount(1,2);
  assert.equal(await metric('Realisasi s.d. Juni 2027').innerText(),'20');
  await advancedToggle.click();
  assert.equal(await advancedToggle.getAttribute('aria-expanded'),'false');
  await expectPortfolioCount(1,2);
  await snapshot.getByRole('button',{name:'Reset filter portofolio',exact:true}).click();
  await advancedToggle.click();
  assert.equal(await filterTrigger('Sales').innerText(),'Semua');
  const filterViewport=page.viewportSize();
  await page.setViewportSize({width:390,height:844});
  assert.equal(await snapshot.locator('.portfolio-filter-grid').evaluate(el=>getComputedStyle(el).gridTemplateColumns.split(' ').length),1);
  await capture('C372-advanced-filters-mobile');
  if(filterViewport)await page.setViewportSize(filterViewport);
  await chooseFilter('Pelanggan',['Client B']);
  await expectPortfolioCount(1,2);
  assert.equal(await metric('BA yang dikejar').innerText(),'0');
  assert.equal(await pillarComposition.count(),0,'Non-pillar filters center the summary as in Sites');
  assert.equal(await metric('Capaian target periode').innerText(),'50%');
  await portfolioSummary.getByText('Capaian tahunan 25%',{exact:true}).waitFor();
  await chooseFilter('Pelanggan',[]);
  await expectPortfolioCount(2,2);
  // C360: dock follows the exact selected values, independently of table columns.
  const filterDock=snapshot.getByRole('complementary',{name:'Filter aktif portofolio'});
  assert.equal(await filterDock.count(),0);
  await chooseFilter('Pelanggan',['Client A','Client B']);
  await chooseFilter('ID proyek',['QA-W1','QA-W2']);
  await filterDock.getByText('Filter aktif · 4',{exact:true}).waitFor();
  assert.equal(await filterDock.getByRole('button',{name:/^Lepas /}).count(),3);
  await filterDock.getByRole('button',{name:'+1',exact:true}).click();
  assert.equal(await filterDock.getByRole('button',{name:/^Lepas /}).count(),4);
  await filterDock.getByRole('button',{name:'Lepas ID proyek: Workbook QA B',exact:true}).click();
  await expectPortfolioCount(1,2);
  assert.equal(await metric('Realisasi s.d. Juni 2027').innerText(),'20');
  assert.equal(await filterDock.evaluate(el=>getComputedStyle(el).position),'static','Portfolio filter controls stay in document flow above the summary');
  await capture('C360-active-filter-dock');
  await filterDock.getByRole('button',{name:'Reset semua filter portofolio',exact:true}).click();
  await filterDock.waitFor({state:'hidden'});
  await expectPortfolioCount(2,2);
  assert.equal(await metric('Realisasi s.d. Juni 2027').innerText(),'30');
  await portfolioSummary.getByText('Capaian tahunan 25%',{exact:true}).waitFor();
  // C349: OR within each category, AND across categories; reset and empty preserve the full scope.
  await filterTrigger('Pelanggan').click();
  await filterSearch('Pelanggan').fill('client a');
  await filterList.getByRole('checkbox',{name:'Client A',exact:true}).waitFor();
  assert.equal(await filterList.getByRole('checkbox',{name:'Client B',exact:true}).count(),0);
  await filterList.getByRole('checkbox',{name:'Client A',exact:true}).check();
  await filterSearch('Pelanggan').fill('CLIENT B');
  await filterList.getByRole('checkbox',{name:'Client B',exact:true}).click();
  await filterSearch('Pelanggan').fill('');
  assert.equal(await filterList.getByRole('checkbox',{name:/^(?!Pilih semua)/,checked:true}).count(),2);
  await filterSearch('Pelanggan').press('Escape');
  await expectPortfolioCount(2,2);
  assert.equal(await metric('Realisasi s.d. Juni 2027').innerText(),'30');
  await portfolioSummary.getByText('Capaian tahunan 25%',{exact:true}).waitFor();
  await chooseFilter('Usia Proyek',['Hijau']);
  await expectPortfolioCount(1,2);
  assert.equal(await metric('Realisasi s.d. Juni 2027').innerText(),'10');
  await chooseFilter('Pelanggan',['Client A']);
  await expectPortfolioCount(0,2);
  await snapshot.getByRole('button',{name:'Reset filter portofolio',exact:true}).click();
  await expectPortfolioCount(2,2);
  await portfolioSummary.getByText('Capaian tahunan 25%',{exact:true}).waitFor();
  for(const label of ['Pelanggan','Usia Proyek']){
    await filterTrigger(label).click();
    assert.equal(await filterList.getByRole('checkbox',{name:/^(?!Pilih semua)/,checked:true}).count(),0);
    await filterSearch(label).press('Escape');
  }
  await filterTrigger('Pelanggan').click();
  await filterSearch('Pelanggan').fill('no matching customer');
  await page.getByText('Tidak ada opsi yang cocok.',{exact:true}).waitFor();
  assert.equal(await page.getByRole('checkbox',{name:/^Pilih semua/}).count(),0);
  // C370 v133: bulk selection acts on search matches, never on hidden options.
  await filterSearch('Pelanggan').fill('client a');
  await page.getByRole('checkbox',{name:'Pilih semua hasil',exact:true}).check();
  assert.equal(await filterList.getByRole('checkbox',{name:/^(?!Pilih semua)/,checked:true}).count(),1);
  await filterSearch('Pelanggan').fill('');
  const selectAllCustomers=page.getByRole('checkbox',{name:'Pilih semua',exact:true});
  assert.equal(await selectAllCustomers.evaluate(el=>el.indeterminate),true);
  await selectAllCustomers.check();
  assert.equal(await filterList.getByRole('checkbox',{name:/^(?!Pilih semua)/,checked:true}).count(),2);
  assert.equal(await filterTrigger('Pelanggan').innerText(),'2 dipilih');
  assert.match(await filterTrigger('Pelanggan').getAttribute('class'),/is-active/);
  await filterSearch('Pelanggan').fill('CLIENT B');
  await page.getByRole('checkbox',{name:'Pilih semua hasil',exact:true}).uncheck();
  await filterSearch('Pelanggan').fill('');
  assert.equal(await filterList.getByRole('checkbox',{name:'Client A',exact:true,checked:true}).count(),1);
  assert.equal(await filterList.getByRole('checkbox',{name:'Client B',exact:true,checked:false}).count(),1);
  await capture('C370-searchable-filter');
  await filterList.getByRole('checkbox',{name:'Client A',exact:true}).uncheck();
  assert.equal(await filterList.getByRole('checkbox',{name:/^(?!Pilih semua)/,checked:true}).count(),0);
  await filterSearch('Pelanggan').press('Escape');
  assert.equal(await filterTrigger('Pelanggan').innerText(),'Semua');
  assert.equal(await filterTrigger('Pelanggan').evaluate(el=>document.activeElement===el),true);
  // C359: search by workbook name or code still selects the exact source row,
  // including an unlinked row whose internal picker key differs from its code.
  const projectChoices=snapshot.locator('.portfolio-multi-options');
  await globalSearch.fill('workbook qa a');
  const namedProjectOption=projectChoices.getByRole('checkbox',{name:/^Workbook QA A.*QA-W1$/});
  await namedProjectOption.waitFor();
  assert.equal(await projectChoices.getByRole('checkbox',{name:/^Workbook QA B/}).count(),0);
  await globalSearch.press('ArrowDown');
  await namedProjectOption.press('Space');
  await globalSearch.fill('qa-w2');
  await projectChoices.getByRole('checkbox',{name:/^Workbook QA B.*QA-W2$/}).check();
  await globalSearch.fill('');
  await globalSearch.press('Escape');
  await expectPortfolioCount(2,2);
  assert.equal(await metric('Realisasi s.d. Juni 2027').innerText(),'30');
  await chooseFilter('ID proyek',['QA-W2']);
  await expectPortfolioCount(1,2);
  assert.equal(await metric('Realisasi s.d. Juni 2027').innerText(),'10');
  await chooseFilter('Pelanggan',['Client A']);
  await expectPortfolioCount(0,2);
  await chooseFilter('ID proyek',[]);
  await expectPortfolioCount(1,2);
  assert.equal(await metric('Realisasi s.d. Juni 2027').innerText(),'20');
  await chooseFilter('ID proyek',['QA-W1','QA-W2']);
  await snapshot.getByRole('button',{name:'Reset filter portofolio',exact:true}).click();
  await expectPortfolioCount(2,2);
  await portfolioSummary.getByText('Capaian tahunan 25%',{exact:true}).waitFor();
  assert.equal(await snapshot.getByRole('button',{name:/^Lepas ID proyek: /}).count(),0);
  for(const label of ['Pelanggan']){
    await filterTrigger(label).click();
    assert.equal(await filterList.getByRole('checkbox',{name:/^(?!Pilih semua)/,checked:true}).count(),0);
    await filterSearch(label).press('Escape');
  }
  // C347: derived age selects the closed project without rewriting the source Conclusion.
  await chooseFilter('Usia Proyek',['Hijau']);
  await expectPortfolioCount(1,2);
  await snapshot.getByText('Workbook QA B',{exact:true}).waitFor();
  assert.equal(await snapshot.getByText('Workbook QA A',{exact:true}).count(),0);
  await filterTrigger('Usia Proyek').click();
  assert.equal(await filterList.getByRole('checkbox',{name:'Tanpa Conclusion',exact:true}).count(),0);
  await filterSearch('Usia Proyek').press('Escape');
  await snapshot.getByRole('button',{name:'Detail proyek QA-W2',exact:true}).click();
  const bauDialog=page.getByRole('dialog',{name:'Detail proyek',exact:true});
  await bauDialog.getByRole('region',{name:'Keuangan 2027'}).waitFor();
  assert.equal(await bauDialog.getByRole('region',{name:'Penagihan dan dokumen'}).count(),1);
  assert.equal(await bauDialog.getByRole('button',{name:'Ubah detail',exact:true}).count(),0);
  await bauDialog.locator('.dialog-actions').getByRole('button',{name:'Tutup',exact:true}).click();
  await bauDialog.waitFor({state:'hidden'});
  assert.equal((await pool.query("SELECT source_values->>30 AS conclusion FROM portfolio_snapshot_rows WHERE project_code='QA-W2'")).rows[0].conclusion,'Tanpa Conclusion');
  await chooseFilter('Usia Proyek',[]);
  await expectPortfolioCount(2,2);
  // C341: the selected workbook row shows all months, including explicit zero and missing data.
  await snapshot.getByRole('button',{name:'Detail proyek QA-W1',exact:true}).click();
  const invoiceDialog=page.getByRole('dialog',{name:'Detail proyek',exact:true});
  await invoiceDialog.getByRole('heading',{name:'Workbook QA A',exact:true}).waitFor();
  // C374 v133: geometry, shared identity/footer, theme and narrow viewport.
  const originalDrawerViewport=page.viewportSize();
  const assertDrawerGeometry=async drawer=>{
    await drawer.evaluate(async element=>{await Promise.all(element.getAnimations().map(animation=>animation.finished.catch(()=>{})))});
    const geometry=await drawer.evaluate(element=>{
      const rect=element.getBoundingClientRect();
      const footer=element.querySelector('.project-drawer-footer').getBoundingClientRect();
      const content=element.querySelector('.dialog-content');
      return {width:rect.width,right:rect.right,top:rect.top,height:rect.height,viewportWidth:innerWidth,viewportHeight:innerHeight,footerBottom:footer.bottom,overflow:getComputedStyle(content).overflowY};
    });
    assert.ok(Math.abs(geometry.width-Math.min(620,geometry.viewportWidth))<=1,JSON.stringify(geometry));
    assert.ok(Math.abs(geometry.right-geometry.viewportWidth)<=1&&Math.abs(geometry.top)<=1,JSON.stringify(geometry));
    assert.ok(Math.abs(geometry.height-geometry.viewportHeight)<=1&&Math.abs(geometry.footerBottom-geometry.height)<=1,JSON.stringify(geometry));
    assert.equal(geometry.overflow,'auto');
  };
  assert.equal(await invoiceDialog.locator('.project-identity .project-id').count(),1);
  assert.equal(await invoiceDialog.locator('.project-identity h2').innerText(),'Workbook QA A');
  await assertDrawerGeometry(invoiceDialog);
  await capture('C374-workbook-desktop');
  await page.setViewportSize({width:390,height:844});
  await assertDrawerGeometry(invoiceDialog);
  await capture('C374-workbook-mobile');
  const oldDrawerTheme=await page.locator('html').getAttribute('data-theme');
  try{
    await page.locator('html').evaluate(el=>el.setAttribute('data-theme','dark'));
    await assertDrawerGeometry(invoiceDialog);
    await capture('C374-workbook-dark-mobile');
  }finally{
    await page.locator('html').evaluate((el,theme)=>theme===null?el.removeAttribute('data-theme'):el.setAttribute('data-theme',theme),oldDrawerTheme);
    if(originalDrawerViewport)await page.setViewportSize(originalDrawerViewport);
  }
  // F6: an authorized administrator may inspect original unlinked workbook
  // metadata without implying that an operational UUID or access exists.
  assert.equal(await invoiceDialog.getByRole('region',{name:'Informasi utama',exact:true}).count(),1);
  assert.equal(await invoiceDialog.getByRole('button',{name:'Buka proyek operasional',exact:true}).count(),0);
  assert.equal(await invoiceDialog.getByRole('button',{name:'Ubah detail',exact:true}).count(),0);
  const financeDetail=invoiceDialog.getByRole('region',{name:'Keuangan 2027',exact:true});
  assert.equal(await financeDetail.getByText('Realisasi periode',{exact:true}).count(),1);
  assert.equal(await invoiceDialog.getByText('Realisasi tahunan',{exact:true}).count(),0);
  assert.equal(await financeDetail.getByText('20',{exact:true}).count(),1);
  assert.equal(await financeDetail.getByText('100',{exact:true}).count(),1);
  assert.equal(await financeDetail.getByText('80',{exact:true}).count(),1);
  assert.equal(await invoiceDialog.getByRole('region',{name:'Penagihan dan dokumen',exact:true}).count(),1);
  assert.equal(await invoiceDialog.getByText('Data asli Excel',{exact:true}).count(),0);
  assert.equal(await invoiceDialog.getByRole('region',{name:'Informasi tambahan',exact:true}).count(),1);
  const invoice=invoiceDialog.locator('.monthly-invoice');
  const invoiceTable=invoice.getByRole('table',{name:'Rincian invoice bulanan 2027'});
  assert.equal(await invoice.evaluate(el=>el.open),true);
  assert.equal(await invoiceTable.locator('tbody tr').count(),12);
  assert.deepEqual(await invoiceTable.locator('tbody th').allTextContents(),['Januari','Februari','Maret','April','Mei','Juni','Juli','Agustus','September','Oktober','November','Desember']);
  assert.equal(await invoiceTable.locator('tbody tr').nth(0).locator('td').innerText(),'0');
  assert.match(await invoiceTable.locator('tbody tr').nth(1).locator('td').textContent(),/Belum tersedia/);
  assert.equal(await invoiceTable.locator('tbody tr').nth(6).locator('td').innerText(),'10');
  assert.equal(await invoice.locator('.monthly-invoice-total strong').innerText(),'10');
  assert.deepEqual(await invoice.evaluate(el=>['.monthly-invoice-label strong','.monthly-invoice-total strong','summary small'].map(s=>getComputedStyle(el.querySelector(s)).fontWeight)),['650','700','500']);
  assert.equal(await invoiceDialog.getByText('Tampilkan semua bulan',{exact:true}).count(),0);
  await invoice.locator('summary').click();
  assert.equal(await invoice.evaluate(el=>el.open),false);
  await invoice.locator('summary').click();
  assert.equal(await invoice.evaluate(el=>el.open),true);
  await invoiceDialog.locator('.dialog-actions').getByRole('button',{name:'Tutup',exact:true}).click();
  await invoiceDialog.waitFor({state:'hidden'});
  // The same drawer opens via row, project name, and keyboard. An unrelated control is inert.
  const activationRow=snapshot.getByRole('row').filter({has:page.getByRole('button',{name:'Detail proyek QA-W1',exact:true})});
  await activationRow.evaluate(el=>{const button=document.createElement('button');button.type='button';button.textContent='C374 QA control';el.cells[0].append(button)});
  await activationRow.getByRole('button',{name:'C374 QA control',exact:true}).click();
  assert.equal(await invoiceDialog.count(),0);
  await activationRow.getByRole('button',{name:'C374 QA control',exact:true}).evaluate(el=>el.remove());
  for(const action of [()=>activationRow.getByRole('cell',{name:'QA-W1',exact:true}).click(),()=>activationRow.getByRole('button',{name:'Workbook QA A',exact:true}).click(),()=>activationRow.press('Enter'),()=>activationRow.press('Space')]){
    await action();
    await invoiceDialog.getByRole('region',{name:'Keuangan 2027'}).waitFor();
    assert.equal(await invoiceDialog.getByRole('button',{name:'Ubah detail',exact:true}).count(),0);
    await invoiceDialog.locator('.dialog-actions').getByRole('button',{name:'Tutup',exact:true}).click();
    await invoiceDialog.waitFor({state:'hidden'});
  }
  await chooseFilter('Pelanggan',['Client A']);
  await expectPortfolioCount(1,2);
  assert.equal(await metric('BA yang dikejar').innerText(),'80');
  const snapshotDownload=page.waitForEvent('download');
  await projectHeader.getByRole('button',{name:'Ekspor Excel',exact:true}).click();
  const snapshotFile=await snapshotDownload;
  assert.match(snapshotFile.suggestedFilename(),/^Portfolio-2027-6-r1\.xlsx$/);
  const snapshotXml=unzipSync(await buffer(await snapshotFile.createReadStream()));
  assert.match(strFromU8(snapshotXml['xl/sharedStrings.xml']),/Workbook QA A/);
  assert.doesNotMatch(strFromU8(snapshotXml['xl/sharedStrings.xml']),/Workbook QA B/);
  // Dashboard uses the direct report export. Master Project still provides the template.
  assert.equal(await projectHeader.getByRole('button',{name:'Unduh Excel',exact:true}).count(),0);
  assert.equal(await projectHeader.getByRole('button',{name:'Excel',exact:true}).count(),0);
  await page.goto(origin+'/#projects');
  const masterHeader=page.locator('.page-heading').filter({has:page.getByRole('heading',{name:'Proyek',exact:true})});
  await masterHeader.getByRole('button',{name:'Excel',exact:true}).click();
  const emptyTemplateDownload=page.waitForEvent('download');
  await masterHeader.getByRole('menuitem',{name:'Unduh template kosong (.xlsx)',exact:true}).click();
  const emptyTemplateFile=await emptyTemplateDownload;
  assert.equal(emptyTemplateFile.suggestedFilename(),'Template-Kosong-Data-Proyek.xlsx');
  const emptyTemplateXml=unzipSync(await buffer(await emptyTemplateFile.createReadStream()));
  const templateSheet=strFromU8(emptyTemplateXml['xl/worksheets/sheet1.xml']);
  const templateStrings=strFromU8(emptyTemplateXml['xl/sharedStrings.xml']);
  // Dropdown validation creates 1,000 empty template rows, not project data.
  const headerRow=templateSheet.match(/<row\b[^>]*\br="1"[^>]*>[\s\S]*?<\/row>/)?.[0];
  assert.ok(headerRow,'Master template includes a header row');
  assert.equal((headerRow.match(/<c\b/g)||[]).length,33);
  assert.doesNotMatch(templateSheet.replace(headerRow,''),/<row\b[^>]*>[\s\S]*?<(?:v|f|is)(?:\s|>)/,'No values, formulas or inline strings in blank data rows');
  assert.match(templateSheet,/<dataValidation\b[^>]*sqref="[^"]*AB2:AB1001/,'Risk dropdown covers all supported rows');
  const headerValues=[...templateStrings.matchAll(/<si><t(?: [^>]*)?>([^<]*)<\/t><\/si>/g)].map(match=>match[1]);
  assert.deepEqual(headerValues.slice(0,33),['No.','No project','Project Desc','Cust.','Div.','Pilar','Sub pilar','Periode awal','Periode akhir','Kont porsi 2027','Real. Rev 2027','Jan','Feb','Mar','Apr','Mei','Jun','Jul','Agu','Sep','Okt','Nov','Des','Stat. Proyek','Stat. Penagihan','Dok.','Usia Proyek','Risk','Sales','PM','Dept','Keterangan Minggu Lalu','Keterangan Saat Ini']);
  assert.doesNotMatch(templateStrings,/Workbook QA [AB]/);
  await page.getByRole('button',{name:'Dashboard',exact:true}).click();
  await snapshot.getByText('Workbook QA A',{exact:true}).waitFor();
  assert.equal((await pool.query('SELECT count(*)::int AS n FROM portfolio_snapshot_rows')).rows[0].n,2);
  assert.equal((await pool.query('SELECT count(*)::int AS n FROM projects')).rows[0].n,0);
  // A second immutable synthetic snapshot with unknown principal amounts.
  const missingValues=fixture('QA-MISSING','Workbook QA Missing','Client C',null);
  missingValues[6]='QA Unmapped';
  missingValues[7]=null;
  missingValues[10]=null;
  missingValues[24]=null;
  missingValues[25]='QA Unknown';
  missingValues[26]=0;
  missingValues[30]=null;
  const missingSave=await page.request.post(origin+'/api/v1/projects/portfolio-snapshot',{headers:{Origin:origin,'X-Shockwave-Request':'1'},data:{year:2027,month:5,expectedSnapshotId:null,rows:[{row:2,values:missingValues}]}});
  assert.equal(missingSave.status(),201);
  const missingSnapshot=(await missingSave.json()).snapshot;
  await pool.query('UPDATE portfolio_active_publication SET snapshot_id=$1 WHERE singleton',[missingSnapshot.id]);
  await page.reload();
  await snapshot.getByRole('button',{name:'Detail proyek QA-MISSING',exact:true}).waitFor();
  assert.equal(await snapshot.getByLabel('Periode snapshot').count(),0);
  assert.equal(await metric('BA yang dikejar').innerText(),'—');
  assert.equal(await metric('Capaian target periode').innerText(),'—');
  await portfolioSummary.getByText('Total sisa positif per proyek · sebagian data belum tersedia',{exact:true}).waitFor();
  await riskChart.getByText('Belum ada BA positif',{exact:true}).waitFor();
  assert.equal(await riskChart.locator('.collection-risk-ring-label strong').innerText(),'—','Unknown finance must not display a zero-percent positive balance');
  const missingRiskButtons=riskChart.locator('button.collection-risk-card');
  assert.ok(await missingRiskButtons.count()>0);
  for(const card of await missingRiskButtons.all())assert.equal(await card.isDisabled(),true,'Unknown amounts must not be drillable as positive BA');
  assert.equal(await riskChart.locator('svg circle[pathLength]').count(),0,'Unknown amounts must not plot a positive-balance segment');
  for(const name of ['Status proyek · Belum tersedia','Status penagihan · QA Unknown','Kelengkapan dokumen · Kode 0'])assert.equal(await statusChoice(name).locator('strong').innerText(),'1 · 100%');
  await statusChoice('Kelengkapan dokumen · Kode 0').click();
  await expectPortfolioCount(1,1);
  await snapshot.getByRole('button',{name:'Reset filter portofolio',exact:true}).click();
  await pillarChoice('Pilar belum terpetakan').waitFor();
  assert.equal(await pillarChoice('Pilar belum terpetakan').locator('strong').innerText(),'1 · 100%');
  assert.equal(await pillarChoice('Pilar belum terpetakan · Belum tersedia').locator('strong').innerText(),'1 · 100%');
  await pillarChoice('Pilar belum terpetakan · Belum tersedia').click();
  await expectPortfolioCount(1,1);
  await snapshot.getByRole('button',{name:'Reset filter portofolio',exact:true}).click();
  await snapshot.getByRole('button',{name:'Detail proyek QA-MISSING',exact:true}).click();
  const missingDialog=page.getByRole('dialog',{name:'Detail proyek',exact:true});
  const missingFinance=missingDialog.getByRole('region',{name:'Keuangan 2027',exact:true});
  for(const label of ['Kontrak porsi 2027','Realisasi periode','BA yang dikejar']){
    const fact=missingFinance.locator('dl>div').filter({has:page.getByText(label,{exact:true})});
    assert.equal(await fact.locator('dd').innerText(),'—');
  }
  assert.equal(await missingDialog.locator('.monthly-invoice tbody tr').count(),12);
  assert.equal(await missingDialog.getByRole('region',{name:'Penagihan dan dokumen',exact:true}).count(),1);
  await missingDialog.locator('.dialog-actions').getByRole('button',{name:'Tutup',exact:true}).click();
  await missingDialog.waitFor({state:'hidden'});
  await chooseFilter('Usia Proyek',['Kosong']);
  await expectPortfolioCount(1,1);
  await snapshot.getByText('Workbook QA Missing',{exact:true}).waitFor();
  await pool.query('UPDATE portfolio_active_publication SET snapshot_id=$1 WHERE singleton',[publication.snapshot.id]);
  await page.reload();
  await snapshot.getByText('Workbook QA A',{exact:true}).waitFor();
  await resultScope.getByText('2 dari 2 proyek dalam hasil',{exact:true}).waitFor();
  assert.equal((await pool.query('SELECT count(*)::int AS n FROM projects')).rows[0].n,0);
  await page.getByRole('button',{name:'Tanya AI',exact:true}).click();
  assert.equal(await page.getByLabel('Model GPT').count(),0);
  // Real file downloads must work without a model request or any project records.
  const summaryResponse=await page.request.get(origin+'/api/assistant/report?kind=all');
  assert.equal(summaryResponse.status(),200);
  const summaryReport=await summaryResponse.json();
  assert.equal(summaryReport.source,'authorized-project-database');
  assert.equal(summaryReport.count,0);
  assert.equal(summaryReport.scope_count,0);
  assert.equal((await page.request.get(origin+'/api/assistant/report?kind=unknown')).status(),400);
  // A request with no authorized projects must not generate an empty download.
  const emptyDownloads=[];
  const recordEmpty=file=>emptyDownloads.push(file.suggestedFilename());
  page.on('download',recordEmpty);
  await page.getByLabel('Pesan',{exact:true}).fill('Top 5 proyek pilar infra dengan kontrak porsi paling banyak dan buatkan PDF.');
  await page.getByRole('button',{name:'Kirim',exact:true}).click();
  const emptyReply=page.getByRole('log').locator('.chat-message:not(.mine)').last();
  await emptyReply.getByText(/Tidak ada proyek yang cocok dalam 0 proyek/).waitFor();
  assert.equal(await emptyReply.locator('details').count(),0);
  assert.deepEqual(emptyDownloads,[]);
  page.off('download',recordEmpty);
  await page.getByLabel('Pesan',{exact:true}).fill('Ringkas progres');
  await page.getByRole('button',{name:'Kirim',exact:true}).click();
  // A local no project answer must not call the model endpoint.
  await page.getByRole('log').getByText(/belum ada proyek|Portofolio:|tidak ada proyek/i).first().waitFor();
  const denied=await page.request.post(origin+'/api/assistant/ask',{headers:{Origin:origin},data:{question:'Ringkas progres',model:'unconfigured'}});
  assert.equal(denied.status(),400);
  // Published v133 groups the sample MoM participants by party in the actual Word file.
  // The deterministic sample must not send any question or project data to an AI provider.
  const momRequests=[];
  const trackMomRequest=request=>{if(['/api/assistant/ask','/api/assistant/stream'].includes(new URL(request.url()).pathname))momRequests.push(request.url())};
  page.on('request',trackMomRequest);
  try{
    await page.getByLabel('Pesan',{exact:true}).fill('Buatkan contoh notulen rapat (MOM) proyek dalam file Word.');
    await page.getByRole('button',{name:'Kirim',exact:true}).click();
    const result=page.getByRole('log').locator('.chat-message:not(.mine)').last();
    await result.getByText('Contoh MOM untuk rapat persiapan UAT sudah siap.',{exact:false}).waitFor();
    const downloadButton=result.getByRole('button',{name:'Unduh Word',exact:true});
    await downloadButton.waitFor();
    const pendingFile=page.waitForEvent('download');
    await downloadButton.click();
    const file=await pendingFile;
    assert.equal(file.suggestedFilename(),'Contoh-Notulen-Rapat.docx');
    const xml=strFromU8(unzipSync(await buffer(await file.createReadStream()))['word/document.xml']);
    const ordered=['>Internal<','>Naya Fiktif · Project Manager<','>Rani Fiktif · Lead QA<','>Pelanggan<','>Ardi Fiktif · Perwakilan pelanggan<'];
    let cursor=-1;
    for(const item of ordered){
      const next=xml.indexOf(item,cursor+1);
      assert.ok(next>cursor,'MoM participant heading/name missing or out of order: '+item);
      cursor=next;
    }
    assert.ok(!xml.includes('>Belum dikelompokkan<'),'Empty legacy participant section must not appear');
    assert.deepEqual(momRequests,[]);
  }finally{page.off('request',trackMomRequest)}
  // A project written by one session is readable by a member and hidden from an unrelated user.
  const members=await pool.query(
    "INSERT INTO users(email,name,password_hash,role,access_group_id,master_unit_id) VALUES ('member@example.test','Member',$1,'pm',(SELECT id FROM access_groups WHERE name='Staff PMO'),(SELECT master_unit_id FROM access_groups WHERE name='Staff PMO')),('other@example.test','Other',$1,'pm',(SELECT id FROM access_groups WHERE name='Staff PMO'),(SELECT master_unit_id FROM access_groups WHERE name='Staff PMO')) RETURNING id,email",
    [await argon2.hash(password)]);
  await page.getByRole('button',{name:'Tutup asisten',exact:true}).click();
  const financialBeforeNative=await snapshot.locator('.snapshot-portfolio-summary .hero-number, .snapshot-portfolio-summary .overview-stat strong').allTextContents();
  assert.equal(financialBeforeNative.length,5,'Compare every report financial metric before adding a native project');
  await page.goto(origin+'/#projects');
  await page.getByRole('heading',{name:'Proyek',exact:true,level:1}).waitFor();
  await page.getByRole('button',{name:'Tambah Proyek',exact:true}).first().click();
  const form=page.getByRole('dialog',{name:'Tambah Proyek'});
  await form.locator('input[name=name]').fill('Proyek Bersama QA');
  await form.locator('select[name=pillarId]').selectOption('pilar-infrastruktur-jaringan');
  await form.locator('input[name=value]').fill('1234567');
  await form.getByRole('button',{name:'Simpan proyek'}).click();
  await form.waitFor({state:'hidden'});
  await page.getByRole('button',{name:'Dashboard',exact:true}).click();
  const nativeProjectRow=snapshot.locator('table.data-table').getByRole('row').filter({has:page.getByRole('button',{name:'Proyek Bersama QA',exact:true})});
  await nativeProjectRow.waitFor();
  await assertUnifiedProjects();
  await expectPortfolioCount(3,3);
  for(const label of ['Kontrak porsi 2027','Jan','Des'])
    assert.equal(await nativeProjectRow.locator('td[data-label="'+label+'"]').innerText(),'—','A native project has no invented report amount: '+label);
  assert.deepEqual(await snapshot.locator('.snapshot-portfolio-summary .hero-number, .snapshot-portfolio-summary .overview-stat strong').allTextContents(),financialBeforeNative,'Adding a native project does not change workbook financial metrics');
  await page.reload();
  await assertUnifiedProjects();
  await page.getByRole('button',{name:'Proyek Bersama QA',exact:true}).waitFor();
  const {rows:[project]}=await pool.query("SELECT id,code FROM projects WHERE name='Proyek Bersama QA'");
  const contractEquals=async amount=>(await pool.query('SELECT contract_value=$2::numeric AS correct FROM projects WHERE id=$1',[project.id,amount])).rows[0].correct;
  assert.equal(await contractEquals(1234567),true);
  await page.goto(origin+'/#projects');
  await page.getByRole('heading',{name:'Proyek',exact:true,level:1}).waitFor();
  await page.getByRole('button',{name:'Proyek Bersama QA',exact:true}).click();
  const projectDetail=page.getByRole('dialog',{name:'Detail proyek',exact:true});
  await projectDetail.getByText('Rp 1,23 juta',{exact:true}).waitFor();
  await assertDrawerGeometry(projectDetail);
  assert.equal(await projectDetail.locator('.project-identity h2').innerText(),'Proyek Bersama QA');
  await projectDetail.getByRole('navigation',{name:'Navigasi detail proyek'}).waitFor();
  await capture('C374-operational-desktop');
  await projectDetail.getByRole('button',{name:'Ubah detail',exact:true}).click();
  const projectEdit=page.getByRole('dialog',{name:'Ubah detail proyek',exact:true});
  assert.equal(await projectEdit.locator('input[name=value]').inputValue(),'1.234.567');
  await projectEdit.locator('input[name=value]').fill('7654321');
  await projectEdit.getByRole('button',{name:'Simpan perubahan',exact:true}).click();
  await projectDetail.getByText('Rp 7,65 juta',{exact:true}).waitFor();
  assert.equal(await contractEquals(7654321),true);
  await projectDetail.getByRole('button',{name:'Tutup',exact:true}).last().click();
  await page.getByRole('button',{name:'Dashboard',exact:true}).click();
  // G5.10: exercise the actual local report, hidden export document and downloads
  // with disposable test values, never an AI provider or production data.
  const originalRevenue=(await pool.query('SELECT revenue_forecast,revenue_actual,progress FROM projects WHERE id=$1',[project.id])).rows[0];
  await pool.query('UPDATE projects SET progress=37,revenue_forecast=12345678,revenue_actual=7654321 WHERE id=$1',[project.id]);
  // Exercise the server query, Markdown table and real auto-download together.
  await page.reload();
  await assertUnifiedProjects();
  await page.getByRole('button',{name:'Tanya AI',exact:true}).click();
  const rankingDownload=page.waitForEvent('download');
  await page.getByLabel('Pesan',{exact:true}).fill('Top 5 proyek progres tertinggi dan buatkan Excel');
  await page.getByRole('button',{name:'Kirim',exact:true}).click();
  const rankingFile=await rankingDownload;
  assert.match(rankingFile.suggestedFilename(),/^Shockwave-Top-5-Progres-\d{4}-\d{2}-\d{2}\.xlsx$/);
  const rankingTable=page.getByRole('log').locator('.chat-message:not(.mine)').last().getByRole('table');
  const rankingCode=await rankingTable.locator('tbody tr td').first().innerText();
  assert.ok(rankingCode.trim());
  const rankingXml=unzipSync(await buffer(await rankingFile.createReadStream()));
  assert.ok(Object.keys(rankingXml).filter(k=>k.startsWith('xl/')&&k.endsWith('.xml')).some(k=>strFromU8(rankingXml[k]).includes(rankingCode)));
  const rankingValue=await rankingTable.locator('tbody tr td').nth(2).innerText();
  const percentage = /^(\d+)(?:,(\d+))?%$/.exec(rankingValue.trim());
  assert.ok(percentage, 'Expected a formatted progress percentage');
  const sheetXml=strFromU8(rankingXml['xl/worksheets/sheet1.xml']);
  const rawProgress = Number(percentage[1] + '.' + (percentage[2] ?? '0')) / 100;
  assert.ok(sheetXml.includes('<v>'+rawProgress+'</v>'),'Excel must store the displayed progress as a number');
  assert.ok(Object.keys(rankingXml).some(key=>key.startsWith('xl/media/')),'Excel chart missing');
  for(const format of ['Word','PDF']){
    const next=page.waitForEvent('download');
    await page.getByLabel('Pesan',{exact:true}).fill('Buatkan '+format+'-nya');
    await page.getByRole('button',{name:'Kirim',exact:true}).click();
    const out=await next;
    const bytes=await buffer(await out.createReadStream());
    assert.ok(out.suggestedFilename().startsWith('Shockwave-Top-5-Progres-'));
    if(format==='Word'){
      const files=unzipSync(bytes);
      assert.ok(strFromU8(files['word/document.xml']).includes(rankingCode));
      assert.ok(Object.keys(files).some(key=>key.startsWith('word/media/')));
    }else{
      assert.equal(bytes.subarray(0,5).toString(),'%PDF-');
      assert.ok(bytes.toString('latin1').includes(rankingCode));
    }
  }
  // A priority export must preserve the action column even with owner details appended.
  const actionExport=page.waitForEvent('download');
  await page.getByLabel('Pesan',{exact:true}).fill('Ringkasan eksekutif untuk direksi dan buatkan Excel');
  await page.getByRole('button',{name:'Kirim',exact:true}).click();
  const portfolioFile=await actionExport;
  assert.match(portfolioFile.suggestedFilename(),/\.xlsx$/);
  const parts=unzipSync(await buffer(await portfolioFile.createReadStream()));
  const summarySheet=strFromU8(parts['xl/worksheets/sheet2.xml']);
  assert.match(summarySheet,/COUNTIF/);
  assert.match(summarySheet,/SUM\(B3:B7\)/);
  assert.match(summarySheet,/REPT/);
  const profileSheet=strFromU8(parts['xl/worksheets/sheet4.xml']);
  assert.match(profileSheet,/IFERROR/);
  const actionTable=page.getByRole('log').locator('.chat-message:not(.mine)').last().getByRole('table').first();
  const firstAction=(await actionTable.locator('tbody tr td').nth(4).innerText()).trim();
  const strings=strFromU8(parts['xl/sharedStrings.xml']);
  const stringsList=[...strings.matchAll(/<si><t[^>]*>(.*?)<\/t><\/si>/gs)].map(m=>m[1]);
  const actionSheet=strFromU8(parts['xl/worksheets/sheet3.xml']);
  const actionIndex=/<c r="C2"[^>]*t="s"><v>(\d+)<\/v>/.exec(actionSheet);
  assert.ok(actionIndex);
  assert.equal(stringsList[Number(actionIndex[1])],firstAction);
  assert.match(actionSheet,/dataValidation[^>]*type="list"/);
  assert.match(actionSheet,/Dalam proses,Terhambat,Selesai/);
  assert.match(actionSheet,/conditionalFormatting/);
  assert.match(strFromU8(parts['xl/worksheets/sheet1.xml']),/conditionalFormatting/);
  const revenueRequests=[];
  const trackRevenueRequest=request=>{if(['/api/assistant/ask','/api/assistant/stream'].includes(new URL(request.url()).pathname))revenueRequests.push(request.url())};
  page.on('request',trackRevenueRequest);
  try{
    await page.reload();
    await assertUnifiedProjects();
    await page.getByRole('button',{name:'Proyek Bersama QA',exact:true}).waitFor();
    await page.getByRole('button',{name:'Tanya AI',exact:true}).click();
    for(const format of ['Word','PDF','Excel']){
      const automatic=page.waitForEvent('download');
      await page.getByLabel('Pesan',{exact:true}).fill('Buat ringkasan pendapatan '+format);
      await page.getByRole('button',{name:'Kirim',exact:true}).click();
      const result=page.getByRole('log').locator('.chat-message:not(.mine)').last();
      const downloadButton=result.getByRole('button',{name:'Unduh '+format,exact:true});
      await downloadButton.waitFor();
      assert.match((await result.locator('.assistant-markdown').innerText()).replace(/\s+/g,' '),/Total prognosa Rp 12,35 juta\. Realisasi tercatat Rp 7,65 juta\./);
      const paper=result.locator('article.paper');
      const excel=format==='Excel';
      const expectedPlan=excel?'Rp 12.345.678':'Rp 12,35 juta';
      const expectedActual=excel?'Rp 7.654.321':'Rp 7,65 juta';
      assert.ok((await paper.textContent()).includes(expectedPlan));
      assert.ok((await paper.textContent()).includes(expectedActual));
      assert.ok((await paper.textContent()).includes('Realisasi tercatat'));
      assert.match(await paper.textContent(),excel?/Nominal dalam Rupiah penuh/:/Nominal dalam Rp juta/);
      const autoFile=await automatic;
      assert.equal(autoFile.suggestedFilename(),'Ringkasan-Pendapatan-2026.'+({Word:'docx',PDF:'pdf',Excel:'xlsx'}[format]));
      assert.equal(await autoFile.failure(),null);
      const pendingFile=page.waitForEvent('download');
      await downloadButton.click();
      const file=await pendingFile;
      assert.equal(file.suggestedFilename(),'Ringkasan-Pendapatan-2026.'+({Word:'docx',PDF:'pdf',Excel:'xlsx'}[format]));
      const bytes=await buffer(await file.createReadStream());
      if(format==='PDF')assert.equal(bytes.subarray(0,5).toString(),'%PDF-');
      else{
        const zip=unzipSync(bytes);
        const xml=strFromU8(zip[format==='Word'?'word/document.xml':'xl/sharedStrings.xml']);
        assert.ok(xml.includes(expectedPlan));
        assert.ok(xml.includes(expectedActual));
      }
    }
    assert.deepEqual(revenueRequests,[],'Deterministic revenue export must not send project data to AI');
    assert.equal((await pool.query('SELECT revenue_forecast=12345678 AND revenue_actual=7654321 AS unchanged FROM projects WHERE id=$1',[project.id])).rows[0].unchanged,true);
    await page.getByRole('button',{name:'Tutup asisten',exact:true}).click();
  }finally{
    page.off('request',trackRevenueRequest);
    await pool.query('UPDATE projects SET revenue_forecast=$2,revenue_actual=$3,progress=$4 WHERE id=$1',[project.id,originalRevenue.revenue_forecast,originalRevenue.revenue_actual,originalRevenue.progress]);
  }
  await page.reload();
  await assertUnifiedProjects();
  await page.getByRole('button',{name:'Proyek Bersama QA',exact:true}).waitFor();
  await pool.query('INSERT INTO project_members(project_id,user_id) VALUES($1,$2)',[project.id,members.rows[0].id]);
  // Playwright may see ECONNRESET when an idle loopback connection is reused.
  // Retry only safe reads; mutations and all HTTP status/content assertions stay single-shot.
  const send=(path,method='GET',data)=>page.request.fetch(origin+path,{method,headers:{Origin:origin},data,maxRetries:method==='GET'?2:0});
  const ok=async response=>{assert.ok(response.ok(),await response.text());return response.json()};
  const mom=randomUUID();
  const riskId=randomUUID();
  // This synthetic project deliberately has no linked active PM. The new default
  // must reject that case, while an authorized administrator can select a manual author.
  const riskAuthor=(await pool.query("SELECT id,name FROM users WHERE email='sites@example.test'")).rows[0];
  const unlinkedRisk=await send('/api/v1/documents/risk/'+riskId,'PUT',{version:0,data:{fields:{date:'2026-12-01',authorMode:'project-pm'},projectId:project.id,risks:[]}});
  assert.equal(unlinkedRisk.status(),400,await unlinkedRisk.text());
  for(const [kind,id,data] of [
    ['mom',mom,{fields:{purpose:'Uji Notulen',attendeesInternal:'Internal QA',attendeesCustomer:'Pelanggan QA'},projectId:project.id,logo:'',photos:[],signatures:{},risks:[],followups:[]}],
    ['risk',riskId,{fields:{date:'2026-12-01',authorMode:'manual',authorId:riskAuthor.id},projectId:project.id,risks:[]}],
    ['assignment',randomUUID(),{fields:{date:'2026-12-01'},projectId:project.id}],
    ['operations',project.id,{version:2,project:{name:'Proyek Bersama QA',start:'2026-12-01',end:'2026-12-29',status:'2026-12-01'},phases:[{uid:'qa-phase',name:'QA phase',color:'#266FF1',items:[{uid:'qa-task',name:'QA task',w:100,s:0,v:[100],m:'rata',actual:{}}]}],report:{kendala:[],weeks:{}}}],
    ['logbook','logbook-'+project.id+'-W3',{projectId:project.id,week:3,entries:[]}]
  ]){
    const path='/api/v1/documents/'+kind+'/'+id;
    assert.equal((await ok(await send(path,'PUT',{version:0,data}))).version,1);
    assert.equal((await ok(await send(path))).version,1);
    const revisions=await ok(await send(path+'/revisions'));
    assert.equal(revisions[0].version,1);assert.match(revisions[0].content_hash,/^[a-f0-9]{64}$/);
    assert.equal((await send(path,'PUT',{version:0,data})).status(),409);
  }
  // C326 v107 / G5.9: Super Admin soft archive and restore preserve project data.
  await page.goto(origin+'/#projects');
  await page.getByRole('heading',{name:'Proyek',exact:true,level:1}).waitFor();
  const archiveButton=page.getByRole('button',{name:'Arsipkan Proyek Bersama QA',exact:true});
  await archiveButton.click();
  const archiveConfirm=page.getByRole('dialog',{name:'Hapus proyek dari daftar?'});
  await archiveConfirm.getByRole('button',{name:'Batal',exact:true}).click();
  await archiveConfirm.waitFor({state:'hidden'});
  assert.equal((await pool.query('SELECT archived_at FROM projects WHERE id=$1',[project.id])).rows[0].archived_at,null);
  await archiveButton.click();
  await archiveConfirm.getByRole('button',{name:'Pindahkan ke arsip',exact:true}).click();
  await archiveConfirm.waitFor({state:'hidden'});
  await page.getByRole('button',{name:'Proyek Bersama QA',exact:true}).waitFor({state:'hidden'});
  assert.ok((await pool.query('SELECT archived_at FROM projects WHERE id=$1',[project.id])).rows[0].archived_at);
  assert.equal(await page.getByRole('button',{name:'Arsip proyek',exact:true}).count(),0,'Master restore is centralized in Recycle Bin');
  await page.getByRole('button',{name:'Pengaturan',exact:true}).click();
  await page.getByRole('tab',{name:'Recycle Bin',exact:true}).click();
  const projectArchive=page.getByRole('region',{name:'Recycle Bin',exact:true});
  const recycledProject=(await ok(await send('/api/v1/recycle-bin'))).find(item=>item.kind==='project'&&item.id===project.id);
  assert.ok(recycledProject);assert.ok(recycledProject.name.includes(project.code)&&recycledProject.name.includes('Proyek Bersama QA'));
  const restoreProjectButton=projectArchive.getByRole('button',{name:'Pulihkan '+recycledProject.name,exact:true});
  await projectArchive.getByRole('searchbox',{name:'Cari Recycle Bin',exact:true}).fill('Proyek Bersama QA');
  await restoreProjectButton.click();
  const restoreConfirm=page.getByRole('dialog',{name:'Pulihkan data',exact:true});
  await restoreConfirm.getByRole('button',{name:'Tidak',exact:true}).click();
  await restoreConfirm.waitFor({state:'hidden'});
  assert.ok((await pool.query('SELECT archived_at FROM projects WHERE id=$1',[project.id])).rows[0].archived_at);
  await restoreProjectButton.click();
  await restoreConfirm.getByRole('button',{name:'Iya',exact:true}).click();
  await restoreConfirm.waitFor({state:'hidden'});
  await restoreProjectButton.waitFor({state:'hidden'});
  assert.equal((await pool.query('SELECT archived_at FROM projects WHERE id=$1',[project.id])).rows[0].archived_at,null);
  await page.goto(origin+'/#projects');
  const restoredProjectSearch=page.getByRole('searchbox',{name:'Cari proyek',exact:true});
  await restoredProjectSearch.fill('Proyek Bersama QA');
  await page.getByRole('button',{name:'Proyek Bersama QA',exact:true}).waitFor();
  await restoredProjectSearch.fill('');
  assert.equal((await ok(await send('/api/v1/documents/mom/'+mom))).version,1);
  assert.equal((await pool.query('SELECT count(*)::int AS n FROM project_members WHERE project_id=$1',[project.id])).rows[0].n,1);
  const groupUnit=(await pool.query("SELECT id FROM master_units WHERE lower(btrim(code))='pmo'")).rows[0]?.id||qaUnit;
  const group=await ok(await send('/api/v1/workspace/groups','POST',{name:'Pembaca QA',unitId:groupUnit,menus:['dashboard','projects','mom'],edit:false}));
  await ok(await send('/api/v1/workspace/users/'+members.rows[0].id,'PATCH',{groupId:group.id,unitId:groupUnit}));
  // Link only the QA fixture, leaving QA-W2 unlinked. Do not alter production data.
  await pool.query("UPDATE portfolio_snapshot_rows SET project_id=$1 WHERE project_code='QA-W1'",[project.id]);
  await page.getByRole('button',{name:'Dashboard',exact:true}).click();

  const linkedRow=snapshot.getByRole('row').filter({has:page.getByRole('cell',{name:project.code,exact:true})});
  const linkedEye=linkedRow.getByRole('link',{name:/^Buka Detail Operasional/});
  await linkedEye.waitFor();
  assert.equal(await linkedEye.getAttribute('href'),'#operations/'+encodeURIComponent(project.id)+'/detail');
  assert.equal(await linkedRow.locator('.row-actions > *').count(),1,'Linked dashboard project has one eye action');
  await assertUnifiedProjects();
  const openLinkedOperation=async action=>{
    await action();
    await page.waitForURL(url=>url.hash==='#operations/'+encodeURIComponent(project.id)+'/detail');
    const detail=page.locator('.ops-project-identity');
    await detail.getByRole('heading',{name:'Proyek Bersama QA',exact:true}).waitFor();
    assert.equal(await page.getByRole('tab',{name:'Detail',exact:true}).getAttribute('aria-selected'),'true');
    assert.equal(await page.getByRole('dialog',{name:'Detail proyek',exact:true}).count(),0);
    assert.equal(await page.getByRole('dialog',{name:'Detail proyek workbook'}).count(),0);
    await detail.getByRole('region',{name:'Keuangan 2027',exact:true}).waitFor();
    assert.equal(await detail.getByRole('button',{name:'Ubah detail dan invoice',exact:true}).count(),1);
    return detail;
  };
  const linkedOperation=await openLinkedOperation(()=>linkedRow.getByRole('cell',{name:project.code,exact:true}).click());
  assert.equal(await linkedOperation.getByText('Nilai kontrak (satuan penuh)',{exact:true}).locator('..').locator('dd').innerText(),'7.654.321');
  await page.getByRole('button',{name:'Dashboard',exact:true}).click();
  const historicalBefore=(await pool.query("SELECT * FROM portfolio_snapshot_rows WHERE project_code='QA-W1'")).rows;
  await page.goto(origin+'/#projects');
  await page.getByRole('heading',{name:'Proyek',exact:true,level:1}).waitFor();
  await page.getByRole('button',{name:'Proyek Bersama QA',exact:true}).click();
  await projectDetail.getByRole('button',{name:'Ubah detail',exact:true}).click();
  await projectEdit.locator('input[name=value]').fill('8765432');
  await projectEdit.getByRole('button',{name:'Simpan perubahan',exact:true}).click();
  await projectDetail.getByText('Rp 8,77 juta',{exact:true}).waitFor();
  assert.equal(await contractEquals(8765432),true);
  const weekly=projectDetail.getByRole('region',{name:'Keterangan mingguan',exact:true});
  await weekly.getByText('QA Keterangan',{exact:true}).waitFor();
  await weekly.getByRole('button',{name:'Ubah keterangan mingguan',exact:true}).click();
  const weeklyEdit=page.getByRole('dialog',{name:'Ubah keterangan mingguan',exact:true});
  await weeklyEdit.waitFor({state:'visible'});
  const lastWeekField=weeklyEdit.getByRole('textbox',{name:'Keterangan Minggu Lalu',exact:true});
  const currentWeekField=weeklyEdit.getByRole('textbox',{name:'Keterangan Saat Ini',exact:true});
  await currentWeekField.waitFor({state:'visible'});
  assert.equal(await currentWeekField.getAttribute('name'),'currentWeek');
  assert.equal(await lastWeekField.getAttribute('name'),'lastWeek');
  assert.equal(await currentWeekField.inputValue(),'QA Keterangan');
  await lastWeekField.fill('QA Catatan lalu');
  await currentWeekField.fill('QA Catatan baru');
  const weeklyResponse=page.waitForResponse(r=>r.request().method()==='PATCH'&&new URL(r.url()).pathname==='/api/v1/projects/'+project.id+'/weekly-notes');
  await weeklyEdit.getByRole('button',{name:'Simpan keterangan',exact:true}).click();
  const weeklySaved=await weeklyResponse;assert.equal(weeklySaved.status(),200,await weeklySaved.text());
  await weeklyEdit.waitFor({state:'hidden'});
  await weekly.getByText('QA Catatan baru',{exact:true}).waitFor();
  const comparison=await page.request.post(origin+'/api/assistant/ask',{
    headers:{Origin:origin,'X-Shockwave-Request':'1'},
    data:{question:'Bandingkan keterangan minggu lalu dan minggu ini.'}
  });
  assert.equal(comparison.status(),200);
  const weeklyResult=await comparison.json();
  assert.equal(weeklyResult.mode,'portfolio');
  assert.match(weeklyResult.answer,/QA Catatan lalu.*QA Catatan baru.*Berubah/);
  const evidenceCheck=await page.request.post(origin+'/api/assistant/ask',{
    headers:{Origin:origin,'X-Shockwave-Request':'1'},
    data:{question:'Validasi sumber data seluruh proyek saya.'}
  });
  assert.equal(evidenceCheck.status(),200);
  assert.match((await evidenceCheck.json()).answer,/Keterangan tersimpan/);
  assert.deepEqual((await pool.query('SELECT last_week,current_week FROM project_weekly_notes WHERE project_id=$1',[project.id])).rows[0],{last_week:'QA Catatan lalu',current_week:'QA Catatan baru'});
  assert.deepEqual((await pool.query("SELECT * FROM portfolio_snapshot_rows WHERE project_code='QA-W1'")).rows,historicalBefore);
  await projectDetail.getByRole('button',{name:'Tutup',exact:true}).last().click();
  await page.getByRole('button',{name:'Dashboard',exact:true}).click();
  // The rollback operation now exercises the API directly, so reload to observe external state.
  await page.reload();
  const updatedOperation=await openLinkedOperation(()=>linkedRow.locator('button.table-link').click());
  assert.equal(await updatedOperation.getByText('Keterangan saat ini',{exact:true}).locator('..').locator('dd').innerText(),'QA Catatan baru');
  await page.getByRole('button',{name:'Dashboard',exact:true}).click();
  await assertUnifiedProjects();
  const weeklyExportPromise=page.waitForEvent('download');
  await projectHeader.getByRole('button',{name:'Ekspor Excel',exact:true}).click();
  const weeklyExport=await weeklyExportPromise;
  assert.match(weeklyExport.suggestedFilename(),/xlsx$/);
  const weeklyXml=strFromU8(unzipSync(await buffer(await weeklyExport.createReadStream()))['xl/sharedStrings.xml']);
  assert.match(weeklyXml,/Keterangan Minggu Lalu/);
  assert.match(weeklyXml,/QA Catatan baru/);
  const currentList=snapshot.locator('.portfolio-workbook-list');
  const rolloverButton=page.getByRole('region',{name:'Daftar proyek',exact:true}).getByRole('button',{name:'Pindahkan semua ke minggu lalu',exact:true});
  const projectSearch=snapshot.getByRole('searchbox',{name:'Cari proyek portofolio',exact:true});
  // Published v133 project picker: the selected IDs constrain the same list,
  // drawer navigation and actual downloaded workbook, not just the search UI.
  await page.goto(origin+'/#projects');
  await page.getByRole('heading',{name:'Proyek',exact:true,level:1}).waitFor();
  await page.getByRole('button',{name:'Tambah Proyek',exact:true}).first().click();
  await form.locator('input[name=name]').fill('Proyek Pilihan QA');
  await form.locator('select[name=pillarId]').selectOption('pilar-infrastruktur-jaringan');
  await form.getByRole('button',{name:'Simpan proyek'}).click();
  await form.waitFor({state:'hidden'});
  await page.getByRole('button',{name:'Dashboard',exact:true}).click();
  await currentList.getByRole('button',{name:'Proyek Pilihan QA',exact:true}).waitFor();
  const pickedProject=(await pool.query("SELECT id FROM projects WHERE name='Proyek Pilihan QA'")).rows[0];
  assert.ok(pickedProject?.id);
  const pickedRow=currentList.getByRole('row').filter({has:page.getByRole('button',{name:'Proyek Pilihan QA',exact:true})});
  const pickedEye=pickedRow.getByRole('link',{name:/^Buka Detail Operasional/});
  await pickedEye.waitFor();
  assert.equal(await pickedEye.getAttribute('href'),'#operations/'+encodeURIComponent(pickedProject.id)+'/detail');
  await projectSearch.fill('QA');
  const currentProjectOptions=snapshot.locator('.portfolio-multi-options');
  await currentProjectOptions.getByRole('checkbox',{name:/^Proyek Bersama QA/}).check();
  await currentProjectOptions.getByRole('checkbox',{name:/^Proyek Pilihan QA/}).check();
  await projectSearch.fill('Different text while selected');
  await projectSearch.press('Escape');
  const chosenProjects=snapshot.getByRole('complementary',{name:'Filter aktif portofolio',exact:true});
  assert.equal(await chosenProjects.getByRole('button',{name:/^Lepas ID proyek: /}).count(),2);
  await currentList.getByRole('button',{name:'Proyek Bersama QA',exact:true}).waitFor();
  await currentList.getByRole('button',{name:'Proyek Pilihan QA',exact:true}).waitFor();
  assert.equal(await currentList.locator('table.data-table tbody tr').count(),2,'Selected IDs constrain the unified project list');
  assert.equal(await projectHeader.getByRole('button',{name:'Unduh Excel',exact:true}).count(),0);
  assert.equal(await projectHeader.getByRole('button',{name:'Excel',exact:true}).count(),0);
  const pickedReportDownload=page.waitForEvent('download');
  await projectHeader.getByRole('button',{name:'Ekspor Excel',exact:true}).click();
  const pickedReportWorkbook=strFromU8(unzipSync(await buffer(await (await pickedReportDownload).createReadStream()))['xl/sharedStrings.xml']);
  assert.ok(pickedReportWorkbook.includes('Proyek Bersama QA'));
  assert.ok(!pickedReportWorkbook.includes('Proyek Pilihan QA')&&!pickedReportWorkbook.includes('Workbook QA B'),'Report export excludes native rows and respects selected report IDs');
  await chosenProjects.getByRole('button',{name:'Lepas ID proyek: Proyek Pilihan QA',exact:true}).click();
  assert.equal(await currentList.getByRole('button',{name:'Proyek Pilihan QA',exact:true}).count(),0);
  await snapshot.getByRole('button',{name:'Reset filter portofolio',exact:true}).click();
  assert.equal(await projectSearch.inputValue(),'');
  await page.goto(origin+'/#projects');
  await page.getByRole('heading',{name:'Proyek',exact:true,level:1}).waitFor();
  await page.getByRole('searchbox',{name:'Cari proyek',exact:true}).fill('Proyek Pilihan QA');
  await page.getByRole('button',{name:'Arsipkan Proyek Pilihan QA',exact:true}).click();
  const temporaryArchive=page.getByRole('dialog',{name:'Hapus proyek dari daftar?',exact:true});
  await temporaryArchive.getByRole('button',{name:'Pindahkan ke arsip',exact:true}).click();
  await temporaryArchive.waitFor({state:'hidden'});
  const masterSearch=page.getByRole('searchbox',{name:'Cari proyek',exact:true});
  await masterSearch.fill('Nonexistent QA project');
  await page.getByRole('region',{name:'Daftar proyek',exact:true}).locator('tbody tr').first().waitFor({state:'hidden'});
  // The bulk rollover button has intentionally been removed from Master Projects.
  // Keep the backend preview/commit assertions, independent of the currently empty UI filter.
  assert.equal(await rolloverButton.count(),0);
  const rolloverPath='/api/v1/projects/weekly-notes/rollover';
  const impact=await ok(await send(rolloverPath));
  assert.equal(impact.count,1);assert.equal(impact.replaced,1);assert.match(impact.token,/^[a-f0-9]{64}$/);
  assert.equal((await pool.query('SELECT current_week FROM project_weekly_notes WHERE project_id=$1',[project.id])).rows[0].current_week,'QA Catatan baru');
  const checkedAgain=await ok(await send(rolloverPath));assert.deepEqual(checkedAgain,impact);
  const rolled=await send(rolloverPath,'POST',{token:checkedAgain.token});assert.equal(rolled.status(),200,await rolled.text());
  assert.deepEqual(await rolled.json(),{count:1});
  assert.equal((await ok(await send(rolloverPath))).count,0);
  await masterSearch.fill('');
  assert.deepEqual((await pool.query('SELECT last_week,current_week FROM project_weekly_notes WHERE project_id=$1',[project.id])).rows[0],{last_week:'QA Catatan baru',current_week:''});
  assert.deepEqual((await pool.query("SELECT * FROM portfolio_snapshot_rows WHERE project_code='QA-W1'")).rows,historicalBefore);
  await page.getByRole('button',{name:'Dashboard',exact:true}).click();
  // The rollback operation now exercises the API directly, so reload to observe external state.
  await page.reload();
  const rolledOperation=await openLinkedOperation(()=>linkedRow.locator('button.table-link').click());
  assert.equal(await rolledOperation.getByText('Keterangan minggu lalu',{exact:true}).locator('..').locator('dd').innerText(),'QA Catatan baru');
  assert.match(await rolledOperation.getByText('Keterangan saat ini',{exact:true}).locator('..').locator('dd').innerText(),/^[-\u2014]$/);
  await page.getByRole('button',{name:'Dashboard',exact:true}).click();
  for(const [index,member] of members.rows.entries()){
    const memberPage=await browser.newPage();
    await memberPage.goto(origin);
    await memberPage.locator('#login-id').fill(member.email);
    await memberPage.locator('#login-password').fill(password);
    await memberPage.getByRole('button',{name:'Masuk',exact:true}).click();
    await memberPage.getByRole('button',{name:'Dashboard',exact:true}).click();
    const memberReportResponse=await memberPage.request.get(origin+'/api/v1/projects/portfolio-snapshot?year=2027&month=6');
    assert.equal(memberReportResponse.status(),200,'Dashboard-only user receives redacted scoped report');
    const memberReport=await memberReportResponse.json();
    assert.deepEqual(memberReport.rows.map(r=>r.project_id),index===0?[project.id]:[]);
    assert.ok(memberReport.rows.every(r=>r.contract_amount===null&&r.actual_amount===null&&r.paid_through_cutoff===null&&r.monthly_amounts.every(v=>v===null)&&r.source_values.slice(10,24).every(v=>v===null)&&r.source_values[25]===null&&r.source_values.slice(30).every(v=>v===null)));
    assert.equal((await memberPage.request.get(origin+'/api/v1/projects/portfolio-target?year=2027&month=6')).status(),index===0?403:200,'Custom non-finance role denied target; approved Staff PMO can read target only');
    await memberPage.getByRole('heading',{name:'Project Management',level:1,exact:true}).waitFor();
    const memberPortfolio=memberPage.getByRole('region',{name:'Snapshot portofolio keuangan'});
    await memberPortfolio.waitFor();
    if(index===0)await memberPortfolio.getByRole('heading',{name:'Data proyek',exact:true}).waitFor();
    else await memberPortfolio.getByText('Belum ada snapshot workbook.',{exact:true}).waitFor();
    assert.equal(await memberPage.getByRole('button',{name:'Kelola proyek operasional',exact:true}).count(),0);
    assert.equal(await memberPortfolio.locator('table.data-table th').filter({hasText:/Kontrak porsi|Realisasi revenue|Penagihan|Keterangan/}).count(),0);
    assert.equal(await memberPage.getByRole('button',{name:'Arsip proyek',exact:true}).count(),0);
    assert.equal((await memberPage.request.patch(origin+'/api/v1/workspace/user-unit',{headers:{Origin:origin,'X-Shockwave-Request':'1'},data:{userId:member.id,unitId:qaUnit}})).status(),403,'Non-admins cannot assign user units');
    const nonFinanceProjects=(await (await memberPage.request.get(origin+'/api/projects')).json()).projects;
    assert.ok(nonFinanceProjects.every(p=>!Object.hasOwn(p,'weekly_notes')));
    assert.equal(await memberPage.getByRole('button',{name:'Pindahkan semua ke minggu lalu',exact:true}).count(),0);
    // Both explicitly assigned groups lack Finance. Neither may obtain a
    // rollover token, even when there are zero visible projects.
    const memberPreview=await memberPage.request.get(origin+'/api/v1/projects/weekly-notes/rollover');
    assert.equal(memberPreview.status(),403,await memberPreview.text());
    assert.equal((await memberPage.request.patch(origin+'/api/v1/projects/'+project.id+'/weekly-notes',{headers:{Origin:origin},data:{lastWeek:'forbidden',weeklyBaseline:{lastWeek:'',currentWeek:''}}})).status(),403);
    assert.equal(await memberPage.getByRole('button',{name:'Hapus Proyek Bersama QA',exact:true}).count(),0);
    assert.equal((await memberPage.request.get(origin+'/api/admin/archives')).status(),403);
    assert.equal((await memberPage.request.delete(origin+'/api/projects/'+project.id,{headers:{Origin:origin}})).status(),403);
    assert.equal((await memberPage.request.post(origin+'/api/admin/archives/'+project.id+'/restore',{headers:{Origin:origin}})).status(),403);
    assert.equal((await pool.query('SELECT archived_at FROM projects WHERE id=$1',[project.id])).rows[0].archived_at,null);
    const row=memberPage.getByRole('button',{name:/^Proyek Bersama QA(?:$| ·)/});
    if(index===0)await row.first().waitFor();
    else assert.equal(await row.count(),0);
    // Picker options come exclusively from the authenticated project list.
    const memberSearch=memberPage.getByRole('searchbox',{name:index===0?'Cari proyek portofolio':'Cari dalam daftar proyek',exact:true});
    await memberSearch.fill('Proyek Bersama QA');
    // Unified staff dashboard moves the scoped picker into the top filter panel.
    // Never locate it through the old .projects-panel container.
    const memberOptions=memberPage.locator('.portfolio-multi-options:visible');
    await memberOptions.waitFor();
    assert.equal(await memberOptions.getByRole('checkbox',{name:/^Proyek Bersama QA/}).count(),index===0?1:0);
    await memberSearch.press('Escape');
    const restricted=await memberPage.request.put(origin+'/api/v1/documents/mom/'+mom,{headers:{Origin:origin},data:{version:1,data:{projectId:project.id,fields:{}}}});
    assert.equal(restricted.status(),403);
    const memberHistory=await memberPage.request.get(origin+'/api/v1/documents/mom/'+mom+'/revisions');
    assert.equal(memberHistory.status(),index===0?200:404);
    const docs=await memberPage.request.get(origin+'/api/v1/documents/mom');
    assert.equal((await docs.json()).length,index===0?1:0);
    await memberPage.close();
  }
  // C374b: use the built-in Finance-enabled group for both non-admins,
  // preserving the original read-only custom-group regression above.
  const financeGroup=(await pool.query("SELECT id,master_unit_id FROM access_groups WHERE name='Manajer PMO' AND 'finance'=ANY(menus)")).rows[0];
  assert.ok(financeGroup,'Expected built-in Finance-enabled Manajer PMO group');
  await pool.query("UPDATE access_groups SET data_scope='assigned' WHERE id=$1",[financeGroup.id]);
  for(const [index,member] of members.rows.entries()){
    const previousGroup=(await pool.query('SELECT access_group_id FROM users WHERE id=$1',[member.id])).rows[0].access_group_id;
    await pool.query('UPDATE users SET access_group_id=$1,master_unit_id=(SELECT master_unit_id FROM access_groups WHERE id=$1) WHERE id=$2',[financeGroup.id,member.id]);
    const memberPage=await browser.newPage();
    try{
      await memberPage.clock.setFixedTime(new Date('2027-02-12T05:00:00Z'));
      await memberPage.goto(origin);
      await memberPage.locator('#login-id').fill(member.email);
      await memberPage.locator('#login-password').fill(password);
      await memberPage.getByRole('button',{name:'Masuk',exact:true}).click();
      await memberPage.getByRole('button',{name:'Dashboard',exact:true}).click();
      const financeResponse=await memberPage.request.get(origin+'/api/v1/projects/portfolio-snapshot?year=2027&month=6&revision=1');
      assert.equal(financeResponse.status(),200);
      const financeReport=await financeResponse.json();
      assert.equal(financeReport.scope,'visible');
      assert.deepEqual(financeReport.rows.map(row=>row.project_id),index===0?[project.id]:[]);
      await memberPage.getByRole('region',{name:'Snapshot portofolio keuangan'}).waitFor();
      if(index!==0)await memberPage.getByRole('region',{name:'Snapshot portofolio keuangan'}).getByText('Belum ada snapshot workbook.',{exact:true}).waitFor();
    // C374b: existing protected project resource must reject direct access, not just hide the row.
    const direct=await memberPage.request.get(origin+'/api/v1/documents/operations/'+project.id);
    assert.equal(index===0?direct.status()===200:[403,404].includes(direct.status()),true);
    const memberSnapshot=memberPage.getByRole('region',{name:'Snapshot portofolio keuangan'});
    const memberOperational=memberPage.getByRole('region',{name:'Daftar proyek',exact:true});
    if(index===0){
      await memberSnapshot.getByRole('row').filter({has:memberPage.getByRole('cell',{name:project.code,exact:true})}).waitFor();
      assert.equal(await memberPage.getByRole('button',{name:'Kelola proyek operasional',exact:true}).count(),0);
      assert.equal(await memberOperational.count(),0,'Finance-enabled manager has one unified project list');
      await memberSnapshot.getByRole('button',{name:/^Proyek Bersama QA(?:$| ·)/}).click();
      await memberPage.waitForURL(url=>url.hash==='#operations/'+encodeURIComponent(project.id)+'/detail');
      const managerDetail=memberPage.locator('.ops-project-identity');
      await managerDetail.getByRole('heading',{name:'Proyek Bersama QA',exact:true}).waitFor();
      await managerDetail.getByRole('region',{name:'Keuangan 2027',exact:true}).waitFor();
      assert.equal(await memberPage.getByRole('dialog',{name:'Detail proyek',exact:true}).count(),0);
      await memberPage.getByRole('button',{name:'Dashboard',exact:true}).click();
      await memberSnapshot.getByRole('row').filter({has:memberPage.getByRole('cell',{name:project.code,exact:true})}).waitFor();
      assert.equal(await memberPage.locator('main table.data-table:visible').count(),1);
      await memberSnapshot.getByRole('row').filter({has:memberPage.getByRole('cell',{name:project.code,exact:true})}).waitFor();
      assert.equal(await memberOperational.count(),0);
    }else{
      await memberOperational.waitFor();
      assert.equal(await memberOperational.getByRole('button',{name:'Proyek Bersama QA',exact:true}).count(),0);
      assert.equal(await memberPage.getByRole('button',{name:'Kelola proyek operasional',exact:true}).count(),0,'No accessible report retains the operational fallback');
    }
    assert.equal(await memberPage.getByRole('button',{name:'Arsip proyek',exact:true}).count(),0);
    assert.equal(await memberPage.getByRole('button',{name:'Hapus Proyek Bersama QA',exact:true}).count(),0);
    assert.equal((await memberPage.request.delete(origin+'/api/projects/'+project.id,{headers:{Origin:origin}})).status(),403);
    assert.equal((await memberPage.request.post(origin+'/api/admin/archives/'+project.id+'/restore',{headers:{Origin:origin}})).status(),403);
    assert.equal((await pool.query('SELECT archived_at FROM projects WHERE id=$1',[project.id])).rows[0].archived_at,null);
    if(index===0){
      await memberSnapshot.getByRole('row').filter({has:memberPage.getByRole('cell',{name:project.code,exact:true})}).waitFor();
      assert.equal(await memberSnapshot.getByRole('button',{name:'Detail proyek QA-W2',exact:true}).count(),0);
      // All dashboard users now share the modern layout; financial metrics
      // remain bounded to their authorized project scope.
      assert.equal(await memberSnapshot.getByRole('heading',{name:'Project Management',exact:true,level:1}).count(),1);
      const memberSummary=memberSnapshot.getByRole('region',{name:'Ringkasan 2027',exact:true});
      await memberSummary.waitFor();
      await memberSnapshot.getByRole('status').filter({hasText:'1 dari 1 proyek dalam cakupan'}).waitFor();
      assert.equal(await memberSummary.locator('dt').filter({hasText:'Target 2027 (korporat)'}).locator('..').locator('dd').innerText(),'—',
        'Assigned finance role cannot access corporate target');
      const targetChart=memberSnapshot.getByRole('region',{name:'Pembagian target',exact:true});
      assert.equal(await targetChart.count(),0,'Non-admin common layout omits target allocation chart');
      assert.equal((await memberPage.request.get(origin+'/api/v1/projects/portfolio-target?year=2027&month=6')).status(),403);
      const memberStatus=memberSnapshot.getByRole('region',{name:'Status operasional',exact:true});
      assert.match(await memberStatus.getByRole('button',{name:'Status proyek · Aktif',exact:true}).locator('strong').innerText(),/^1 · /,
        'Status counts must include only the assigned project');
      assert.equal(await memberStatus.getByRole('button',{name:'Status penagihan · Tidak',exact:true}).isDisabled(),true);
      assert.match(await memberStatus.getByRole('button',{name:'Kelengkapan dokumen · PKS',exact:true}).locator('strong').innerText(),/^0 · /);
      const memberPeriod=memberSnapshot.getByRole('region',{name:'Potensi revenue bulan ini hingga akhir tahun',exact:true});
      const memberMonth=memberPeriod.getByRole('button',{name:'BA · Bulan ini (Februari)',exact:true});
      const memberYear=memberPeriod.getByRole('button',{name:'BA · Januari–Desember 2027',exact:true});
      assert.equal(await memberMonth.isDisabled(),true);
      assert.equal(await memberYear.isEnabled(),true);
      assert.equal(await memberSnapshot.getByRole('region',{name:'Potensi revenue per bulan',exact:true}).count(),1,'Common invoice chart is available to the assigned finance role');
      assert.equal(await memberSnapshot.getByRole('button',{name:'Detail proyek QA-W2',exact:true}).count(),0,
        'Updated charts and table must not expose another user\'s workbook project');
      const linked=memberSnapshot.getByRole('row').filter({has:memberPage.getByRole('cell',{name:project.code,exact:true})});
      const memberEye=linked.getByRole('link',{name:/^Buka Detail Operasional/});
      await memberEye.waitFor();
      assert.equal(await memberEye.getAttribute('href'),'#operations/'+encodeURIComponent(project.id)+'/detail');
      assert.equal(await linked.locator('.row-actions > *').count(),1);
      await linked.getByRole('cell',{name:project.code,exact:true}).click();
      await memberPage.waitForURL(url=>url.hash==='#operations/'+encodeURIComponent(project.id)+'/detail');
      const memberDetail=memberPage.locator('.ops-project-identity');
      await memberDetail.getByRole('heading',{name:'Proyek Bersama QA',exact:true}).waitFor();
      const july=memberDetail.getByRole('table',{name:'Rincian invoice bulanan 2027',exact:true}).getByRole('row',{name:/^Juli /});
      await july.waitFor();
      assert.equal(await july.getByRole('cell').innerText(),'10');
      assert.equal(await memberPage.getByRole('dialog',{name:'Detail proyek',exact:true}).count(),0);
      assert.equal(await memberPage.getByRole('dialog',{name:'Detail proyek workbook'}).count(),0);
      await memberPage.getByRole('button',{name:'Dashboard',exact:true}).click();
    }else{
      assert.equal(await memberSnapshot.getByRole('row').filter({has:memberPage.getByRole('cell',{name:project.code,exact:true})}).count(),0);
      assert.equal(await memberSnapshot.getByRole('button',{name:'Detail proyek QA-W2',exact:true}).count(),0);
      assert.equal(await memberPage.getByRole('dialog',{name:'Detail proyek',exact:true}).count(),0);
    }
    }finally{
      await memberPage.close();
      await pool.query('UPDATE users SET access_group_id=$1 WHERE id=$2',[previousGroup,member.id]);
    }
  }
  await page.getByRole('button',{name:'Notulen Rapat',exact:true}).first().click();
  await page.getByRole('button',{name:/Arsip dokumen/}).click();
  const archive=page.getByRole('dialog',{name:'Arsip dokumen'});
  // The archive button's accessible name includes its title AND draft/date metadata.
  const savedMom=archive.getByRole('button',{name:/^Uji Notulen\s+Draf\s*·/});
  await savedMom.waitFor({state:'visible'});
  assert.equal(await savedMom.count(),1);
  await savedMom.click();
  await archive.waitFor({state:'hidden'});
  const savedRevision=await ok(await send('/api/v1/documents/mom/'+mom+'/revisions'));
  assert.equal(savedRevision.length,1);
  assert.equal(savedRevision[0].content.fields.purpose,'Uji Notulen');
  assert.equal(savedRevision[0].content.fields.attendeesInternal,'Internal QA');
  assert.equal(savedRevision[0].content.fields.attendeesCustomer,'Pelanggan QA');
  assert.deepEqual(startupErrors,[],'Browser errors during MoM workflow');
  await page.getByRole('button',{name:'Rapat korporat',exact:true}).first().click();
  await page.getByRole('button',{name:'Buat rapat',exact:true}).first().click();
  const meetingForm=page.getByRole('dialog',{name:'Buat rapat'});
  await meetingForm.getByLabel('Tanggal rapat',{exact:true}).fill('03/12/2026');
  await meetingForm.locator('input[name=title]').fill('Rapat QA');
  assert.equal(await meetingForm.getByText('Moderator',{exact:true}).count(),0);
  assert.equal(await meetingForm.getByText('Peserta',{exact:true}).count(),0);
  await meetingForm.getByRole('checkbox',{name:/^Proyek Bersama QA/}).check();
  await meetingForm.getByRole('button',{name:'Buat rapat',exact:true}).click();
  await page.getByRole('heading',{name:'Rapat QA',exact:true}).waitFor();
  await page.getByRole('button',{name:'Informasi rapat'}).click();
  const meetingInfo=page.getByRole('dialog',{name:'Informasi rapat'});
  await meetingInfo.getByRole('button',{name:'Edit',exact:true}).click();
  assert.equal(await meetingInfo.getByText('Moderator',{exact:true}).count(),0);
  assert.equal(await meetingInfo.getByText('Peserta',{exact:true}).count(),0);
  await meetingInfo.locator('textarea').fill('Tinjauan proyek QA');
  await meetingInfo.getByRole('button',{name:'Simpan',exact:true}).click();
  await meetingInfo.locator('dd').filter({hasText:'Tinjauan proyek QA'}).waitFor();
  await meetingInfo.getByRole('button',{name:'Tutup',exact:true}).click();
  // v133 uses full Rupiah in the actual meeting summary document; the
  // review workspace can still show millions. Exercise the rendered paper
  // and the downloaded DOCX, without changing any stored contract value.
  await page.getByRole('button',{name:'Pratinjau dokumen',exact:true}).click();
  const meetingPaper=page.locator('.meeting-paper-table');
  const meetingProjectRow=meetingPaper.getByRole('row').filter({hasText:'Proyek Bersama QA'});
  await meetingProjectRow.waitFor();
  assert.match(await meetingProjectRow.innerText(),/Nilai: Rp 8\.765\.432/);
  await page.getByRole('button',{name:'Unduh',exact:true}).click();
  const meetingWordEvent=page.waitForEvent('download');
  await page.getByRole('menuitem',{name:/Word/}).click();
  const meetingWord=await meetingWordEvent;
  assert.match(meetingWord.suggestedFilename(),/\.docx$/);
  const meetingWordXml=strFromU8(unzipSync(await buffer(await meetingWord.createReadStream()))['word/document.xml']);
  assert.ok(meetingWordXml.includes('Rp 8.765.432'));
  assert.equal(await contractEquals(8765432),true);
  await page.getByRole('button',{name:'Dashboard',exact:true}).first().click();
  const failures=[];
  page.on('pageerror',e=>failures.push(e.message));
  page.on('response',r=>{if(r.url().includes('/api/')&&r.status()>=400)failures.push(r.status()+' '+new URL(r.url()).pathname)});
  const modulePaths={'Rapat korporat':'meetings','Penunjukan PM':'assignment','Daftar risiko':'risk','Operasional':'operations','Notulen Rapat':'mom','BAST':'bast','Lesson Learned':'lesson-learned','Pengaturan':'account'};
  for(const title of ['Rapat korporat','Penunjukan PM','Daftar risiko','Operasional','Notulen Rapat','BAST','Lesson Learned','Pengaturan']){
    await page.goto(origin+'/#'+modulePaths[title]);
    // A same-document hash navigation can be held by the previous module's
    // unsaved-change guard. Reload so every module assertion starts on its URL.
    await page.reload();
    if(await page.locator('#login-id').count()){
      await page.locator('#login-id').fill('sites@example.test');
      await page.locator('#login-password').fill(password);
      await page.getByRole('button',{name:'Masuk',exact:true}).click();
      await page.getByRole('heading',{name:'Proyek',exact:true}).waitFor();
      await page.goto(origin+'/#'+modulePaths[title]);
    }
    await page.locator('main').waitFor();
    const moduleHeading=page.locator('main.content-'+modulePaths[title]+' h1');
    try{await moduleHeading.waitFor()}catch(error){
      console.error('Module navigation diagnostic',title,await page.evaluate(()=>location.hash),await page.locator('main').first().getAttribute('class'),(await page.locator('main').first().innerText()).slice(0,1200));
      throw error;
    }
    await capture('module-'+['Rapat korporat','Penunjukan PM','Daftar risiko','Operasional','Notulen Rapat','BAST','Lesson Learned','Pengaturan'].indexOf(title));
    if(title==='Daftar risiko'){
      const author=page.locator('#risk-author');
      await author.click();
      const authorList=page.getByRole('listbox',{name:'Nama',exact:true});
      await authorList.waitFor();
      assert.ok(await authorList.getByRole('option').count()>1);
      // No project selected: default PM does not invent a signatory. Choose the
      // authorized synthetic administrator and exercise identical keyboard behavior.
      assert.equal(await authorList.getByRole('option',{selected:true}).count(),0);
      await authorList.getByRole('option',{name:riskAuthor.name,exact:true}).click();
      await author.click();
      const selectedAuthor=authorList.getByRole('option',{selected:true});
      await selectedAuthor.waitFor();
      const authorName=await selectedAuthor.innerText();
      const searchAuthor=page.getByRole('combobox',{name:'Cari nama',exact:true});
      assert.equal(await searchAuthor.getAttribute('aria-activedescendant'),await selectedAuthor.getAttribute('id'));
      await searchAuthor.press('Enter');
      await authorList.waitFor({state:'hidden'});
      await author.click();
      await selectedAuthor.waitFor();
      assert.equal(await selectedAuthor.innerText(),authorName);
      await searchAuthor.press('Escape');
      await authorList.waitFor({state:'hidden'});
    }
    if(title==='Operasional'){
      await page.getByRole('button',{name:'Arsip operasional',exact:true}).click();
      const archive=page.getByRole('dialog',{name:'Arsip operasional',exact:true});
      await archive.getByRole('button',{name:/^Proyek Bersama QA · Rencana kerja/}).click();
      await archive.waitFor({state:'hidden'});
      // Check the saved WBS after opening its archive entry.
      const iframe=page.locator('iframe[title="Editor operasional"]');
      await iframe.waitFor({state:'visible'});
      const editor=await (await iframe.elementHandle()).contentFrame();
      assert.ok(editor);
      await editor.waitForFunction(()=>window.PMO_WBS?.get().phases.some(p=>p.items.some(i=>i.uid==='qa-task')));
      assert.equal(await editor.evaluate(()=>window.PMO_WBS.totals().total),100);
      assert.equal(await editor.evaluate(()=>window.PMO_WBS.totals().invalid),0);
    }
  }
  await page.getByRole('button',{name:'BAST',exact:true}).first().click();
  const unsavedBast=page.getByRole('textbox',{name:'Nama pekerjaan',exact:true});
  const dashboardLink=page.getByRole('button',{name:'Dashboard',exact:true});
  const discardBast=page.getByRole('dialog',{name:'Buang perubahan BAST',exact:true});
  await unsavedBast.fill('Perubahan BAST sementara');
  for(const cancel of [
    ()=>discardBast.getByRole('button',{name:'Batal',exact:true}).click(),
    ()=>discardBast.getByRole('button',{name:'Tutup',exact:true}).click(),
    ()=>page.keyboard.press('Escape'),
  ]){
    await dashboardLink.click();
    await discardBast.waitFor();
    await cancel();
    await discardBast.waitFor({state:'hidden'});
    assert.equal(await unsavedBast.inputValue(),'Perubahan BAST sementara');
  }
  await dashboardLink.click();
  await discardBast.getByRole('button',{name:'Buang perubahan',exact:true}).click();
  await page.getByRole('heading',{name:'Dashboard',exact:true}).waitFor();
  await page.getByRole('button',{name:'BAST',exact:true}).click();
  await unsavedBast.waitFor();
  assert.equal(await unsavedBast.inputValue(),'');
  const savedBast=[];
  const bastTemplates=[
    {label:'BAST Pekerjaan',category:'Managed Service',kind:'pekerjaan'},
    {label:'BA MONITORING PDN',category:'Lain-lain',kind:'monitoring'},
    {label:'BA CAPAIAN PDN',category:'Lain-lain',kind:'verifikasi'},
  ];
  for(const {label:template,category,kind} of bastTemplates){
    const selectors=page.locator('.bast-template-selectors select');
    await selectors.nth(0).selectOption(category);
    await selectors.nth(1).selectOption(kind);
    const title='QA '+template;
    const details={
      'Nama proyek':title,
      'Tanggal dokumen':'30/11/2026',
      ...(kind==='pekerjaan'?{}:{'Kota penandatanganan':'Jakarta'}),
      'Nama penanda tangan':'Penguji Penyedia',
      'Jabatan penanda tangan':'Manajer Proyek',
      ...(template==='BAST Pekerjaan'?{
        'Periode dokumen':'November 2026',
        'Periode pelaksanaan pekerjaan':'November 2026',
        'Uraian pekerjaan 1':'Pelaksanaan layanan QA',
        'Periode/Hasil 1':'Hasil pekerjaan QA',
        'Perusahaan Pihak Pertama':'PT Pelanggan Sintetis',
        'Penanda tangan Pihak Pertama':'Penguji Pelanggan',
        'Jabatan Pihak Pertama':'Manajer Pengujian',
      }:{
        'Lokasi pekerjaan':'Kantor QA',
        'Alamat penyedia':'Alamat QA',
        'PDN komitmen (%)':'80',
        ...(kind==='monitoring'?{'Progres pekerjaan (%)':'75','PDN capaian sementara (%)':'82'}:{'PDN hasil verifikasi (%)':'84','Progres pekerjaan (%)':'75','Periode dokumen':'November 2026','Nilai PDN capaian akhir (%)':'83'}),
      }),
    };
    const editor=page.getByRole('region',{name:'Isi dokumen',exact:true});
    for(const [label,value] of Object.entries(details))await editor.getByRole('textbox',{name:label,exact:true}).fill(value);
    await editor.getByRole('checkbox',{name:/Saya mengonfirmasi isi/}).check();
    if(template==='BAST Pekerjaan'){
      // Reviewed Managed Service renders the approved work detail table, with no redundant billing block.
      await page.waitForFunction(()=>Array.from(document.querySelectorAll('.document-page-source .ba-managed-detail tbody td')).some(cell=>cell.textContent?.trim()==='Hasil pekerjaan QA'));
    }
    const pendingSave=page.waitForResponse(r=>r.request().method()==='PUT'&&new URL(r.url()).pathname.startsWith('/api/v1/documents/bast/'));
    await page.getByRole('button',{name:'Simpan draf',exact:true}).click();
    const response=await pendingSave;
    assert.equal(response.status(),200,await response.text());
    const row=await response.json();
    assert.equal(row.version,1);assert.equal(row.data.fields.work,title);
    if(template==='BAST Pekerjaan'){assert.deepEqual(row.data.billing,[]);assert.equal(row.data.htmlData.fields.managedLayout,'reviewed-v1');assert.equal(row.data.htmlData.rows.managedWorkRows[0].result,'Hasil pekerjaan QA');}
    await page.getByText('Draf BAST disimpan.',{exact:true}).waitFor();
    savedBast.push({template,title,row,kind});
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
  {
    // The source BA Ceklis must not regress to the old generic 6-column form.
    const selectors=page.locator('.bast-template-selectors select');
    await selectors.nth(0).selectOption('Infrastructure');
    await selectors.nth(1).selectOption('ceklis');
    // Export is intentionally disabled until required BAST fields are populated.
    // Use synthetic values, keeping the production validation gate enabled.
    const checklistEditor=page.getByRole('region',{name:'Isi dokumen',exact:true});
    for(const [label,value] of Object.entries({
      'Nama pekerjaan':'Pemeriksaan jaringan contoh',
      'Tanggal dokumen':'30/11/2026',
      'Kota penandatanganan':'Jakarta',
      'Nama penanda tangan':'Penguji Penyedia',
      'Jabatan penanda tangan':'Manajer Proyek',
    })){
      const field=checklistEditor.getByRole('textbox',{name:label,exact:true});
      // The consultant's optional name now precedes the required provider signatory.
      await (label==='Nama penanda tangan'?field.and(checklistEditor.locator('input[aria-required=true]')):field.first()).fill(value);
    }
    const checklistDownload=page.getByRole('button',{name:'Unduh',exact:true});
    assert.equal(await checklistDownload.isEnabled(),true,'Ceklis with all required fields should permit export');
    const source=page.locator('.document-page-source > article.bast-paper');
    assert.equal(await source.locator('.ba-source-checklist-table thead tr').count(),2,
      'Checklist must keep the two-tier source header');
    // Other source renderers can use the same group-row styling; limit this
    // assertion to the checklist table's own body and verify exact A-D labels.
    const checklistGroups=await source.locator('.ba-source-checklist-table tbody > tr.ba-source-group-row th:first-child').allTextContents();
    assert.deepEqual(checklistGroups.map(label=>label.trim()),['A','B','C','D'],
      'Checklist must keep its four source categories in the intended order');
    assert.equal(await source.locator('[data-document-page-break]').count(),1,
      'Checklist must keep the separate sign-off page');
    assert.equal(await source.locator('.ba-source-sign-table td').count(),9,
      'Checklist must preserve three sign-off roles');
    await page.getByRole('button',{name:'Unduh',exact:true}).click();
    const documentFile=page.waitForEvent('download');
    await page.getByRole('menuitem',{name:/Word/}).click();
    const word=await documentFile;
    const xml=strFromU8(unzipSync(await buffer(await word.createReadStream()))['word/document.xml']);
    assert.match(xml,/PEKERJAAN KOMUNIKASI TELEPON/);
    assert.match(xml,/w:pageBreakBefore/);
    assert.match(xml,/w:gridSpan/);
    // This document is a synthetic export-only fixture. Discard its unsaved
    // changes before the archive regression (which expects three saved BASTs).
    await page.getByRole('button',{name:'BAST Baru',exact:true}).click();
    const discardCeklis=page.getByRole('dialog',{name:'Ganti draf aktif',exact:true});
    await discardCeklis.getByRole('button',{name:'Lanjutkan',exact:true}).click();
    await discardCeklis.waitFor({state:'hidden'});
  }
  {
    // Every supplied source BA must render its own layout while reusing
    // the existing template ID. No generic BAST fallback is allowed here.
    const sourceCases=[
      ['Infrastructure','bast1','ba-source-bast1'],
      ['Infrastructure','progress100','ba-source-progress100'],
      ['Infrastructure','laporan100','ba-source-laporan100'],
      ['Infrastructure','parsial','ba-source-parsial'],
      ['Infrastructure','ceklis','ba-source-checklist'],
      ['Infrastructure','tescom','ba-source-tescom'],
      ['Infrastructure','trainingInfra','ba-source-trainingInfra'],
      ['Infrastructure','manualBook','ba-source-manualBook'],
      ['Software','fsdtsd','ba-reviewed'],
      ['Software','sit','ba-reviewed'],
      ['Software','uat','ba-reviewed'],
      ['Software','golive','ba-reviewed'],
      ['Software','pir','ba-reviewed'],
      ['Software','trainingSoftware','ba-reviewed'],
      ['Managed Service','pekerjaan','ba-managed-reviewed'],
      ['Managed Service','onboarding','ba-managed-reviewed'],
      ['Managed Service','sla','ba-managed-reviewed'],
      ['Lain-lain','monitoring','ba-compliance-reviewed'],
      ['Lain-lain','monitoringTkdn','ba-compliance-reviewed'],
      ['Lain-lain','verifikasi','ba-compliance-reviewed'],
      ['Lain-lain','capaianTkdn','ba-compliance-reviewed'],
    ];
    assert.equal(sourceCases.length,21);
    const selectors=page.locator('.bast-template-selectors select');
    for(const [category,kind,cls] of sourceCases){
      await selectors.nth(0).selectOption(category);
      await selectors.nth(1).selectOption(kind);
      const paper=page.locator('.document-page-source > article.bast-paper');
      await paper.locator('.'+cls).waitFor({state:'attached'});
      assert.equal(await paper.locator(':scope > .ba-source, :scope > .ba-reviewed').count(),1,
        'Source layout must not be mixed with a generic BAST layout: '+kind);
    }
  }
  {
    const selectors=page.locator('.bast-template-selectors select');
    assert.deepEqual(await selectors.nth(0).locator('option').evaluateAll(items=>items.map(option=>option.value)),['Infrastructure','Software','Managed Service','Lain-lain']);
    await selectors.nth(0).selectOption('Software');
    await selectors.nth(1).selectOption('fsdtsd');
    const editor=page.getByRole('region',{name:'Isi dokumen',exact:true});
    const details={
      'Nama proyek':'QA BA FSD Sintetis',
      'Tanggal dokumen':'30/11/2026',
      'Kota penandatanganan':'Jakarta',
      'Perusahaan Pihak Pertama':'PT Contoh Satu',
      'Penanda tangan Pihak Pertama':'PM Contoh 1',
      'Jabatan Pihak Pertama':'Manajer',
      'Nama penanda tangan':'PM Contoh 2',
      'Jabatan penanda tangan':'Project Manager',
    };
    for(const [label,value] of Object.entries(details))await editor.getByRole('textbox',{name:label,exact:true}).fill(value);
    const download=page.getByRole('button',{name:'Unduh',exact:true});
    await download.waitFor();
    await editor.getByRole('checkbox',{name:/Saya mengonfirmasi isi/}).check();
    for(const format of ['Word','PDF']){
      await download.click();
      const pendingFile=page.waitForEvent('download');
      await page.getByRole('menuitem',{name:new RegExp(format)}).click();
      const file=await pendingFile;
      assert.ok(file.suggestedFilename().startsWith('BA-FSD-2026-11-30'));
      const bytes=await buffer(await file.createReadStream());
      if(format==='Word'){
        const xml=strFromU8(unzipSync(bytes)['word/document.xml']);
        assert.ok(xml.includes('QA BA FSD Sintetis'));
        assert.ok(xml.includes('PT Contoh Satu'));
        assert.doesNotMatch(xml,/\{\{[A-Z0-9_]+\}\}/);
      }else assert.equal(bytes.subarray(0,5).toString(),'%PDF-');
    }
  }
  await page.reload();
  await page.getByRole('button',{name:'BAST',exact:true}).first().click();
  for(const {template,title,row,kind} of savedBast){
    // Every reopening must complete a fresh archive request before checking rendered rows.
    const archiveResponse=page.waitForResponse(r=>r.request().method()==='GET'&&new URL(r.url()).pathname==='/api/v1/documents/bast');
    await page.getByRole('button',{name:'Arsip dokumen',exact:true}).click();
    const archive=page.getByRole('dialog',{name:'Arsip dokumen BAST',exact:true});
    const response=await archiveResponse;
    assert.equal(response.status(),200,await response.text());
    const archived=await response.json();
    assert.equal(archived.filter(entry=>entry.id===row.id&&entry.version===1&&entry.data.fields.work===title).length,1);
    await archive.getByText('Memuat arsip…',{exact:true}).waitFor({state:'hidden'});
    await archive.getByRole('searchbox',{name:'Cari arsip BAST',exact:true}).fill(title);
    const saved=archive.getByRole('button',{name:new RegExp('^'+title+' '+template+' · Draf')});
    await saved.waitFor({state:'visible'});assert.equal(await saved.count(),1);
    await saved.click();await archive.waitFor({state:'hidden'});
    assert.equal(await page.locator('.bast-template-selectors select').nth(1).inputValue(),kind);
    assert.equal(await page.getByRole('textbox',{name:'Nama proyek',exact:true}).inputValue(),title);
    const historyResponse=page.waitForResponse(r=>r.request().method()==='GET'&&new URL(r.url()).pathname==='/api/v1/documents/bast/'+row.id+'/revisions');
    await page.getByRole('button',{name:'Riwayat versi',exact:true}).click();
    const res=await historyResponse;assert.equal(res.status(),200,await res.text());
    const revisions=await res.json();assert.equal(revisions[0].version,1);
    assert.match(revisions[0].content_hash,/^[a-f0-9]{64}$/);
    const dialog=page.getByRole('dialog',{name:'Riwayat versi'});
    const item=dialog.locator('summary').filter({hasText:/^Versi 1\s*·\s*Disimpan/});
    await item.click();
    const content=item.locator('..').locator('pre');await content.waitFor({state:'visible'});
    assert.deepEqual(JSON.parse(await content.innerText()),revisions[0].content);
    assert.equal(revisions[0].content.fields.work,title);
    await dialog.getByRole('button',{name:'Tutup',exact:true}).click();
    await dialog.waitFor({state:'hidden'});
  }
  const last=savedBast.at(-1);
  await page.getByRole('textbox',{name:'Nama proyek',exact:true}).fill(last.title+' revised');
  const revisedResponse=page.waitForResponse(r=>r.request().method()==='PUT'&&new URL(r.url()).pathname==='/api/v1/documents/bast/'+last.row.id);
  await page.getByRole('button',{name:'Simpan draf',exact:true}).click();
  const revised=await revisedResponse;assert.equal(revised.status(),200,await revised.text());assert.equal((await revised.json()).version,2);
  await page.getByText('Draf BAST disimpan.',{exact:true}).waitFor();
  assert.equal((await pool.query("SELECT count(*)::int AS n FROM workspace_documents WHERE kind='bast'")).rows[0].n,3);
  assert.equal((await pool.query("SELECT count(*)::int AS n FROM workspace_document_revisions WHERE kind='bast'")).rows[0].n,4);
  // A4: real v133 XLSX with split weekly notes and contract-note suffix,
  // publish through the browser, re-export, and import the actual export.
  await pool.query("INSERT INTO master_entries(kind,name,code) VALUES('customer','Client A','QA-CLIENT-A'),('customer','Client B','QA-CLIENT-B'),('sales','QA Sales',''),('pm','QA PM',''),('pm','QA PM B','')");
  const splitHeaders=[...headers.slice(0,-1),'Keterangan Minggu Lalu','Keterangan Saat Ini','Catatan SPK / PKS'];
  const splitValues=fixture('QA-V133','Workbook split QA','Client A',20);
  splitValues[8]='2027-01-01';splitValues[9]='2027-12-31';
  splitValues[31]='QA Previous week';splitValues.push('QA Current week','QA Contract note');
  const splitParts=unzipSync(xlsx);
  splitParts['xl/worksheets/sheet1.xml']=strToU8('<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>'+xmlRow(1,splitHeaders)+xmlRow(2,splitValues)+'</sheetData></worksheet>');
  const splitBytes=Buffer.from(zipSync(splitParts));
  async function publishSplit(bytes,name,revision,integrate=false,expectedRows=[splitValues],impactText='0 terhubung · 0 perlu persetujuan UUID · 1 proyek baru · 0 konflik'){
    await page.goto(origin+'/#projects');
    await page.locator('.page-heading').getByRole('button',{name:'Excel',exact:true}).click();
    await page.locator('.page-heading').getByRole('menu',{name:'Excel',exact:true}).getByRole('menuitem',{name:'Impor Excel',exact:true}).click();
    assert.equal(await importer.getByLabel('Jenis impor',{exact:true}).inputValue(),'portfolio');
    await importer.getByLabel('Jenis impor',{exact:true}).selectOption('portfolio');
    await importer.getByLabel('Pilih file .xlsx',{exact:true}).setInputFiles({name,mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:bytes});
    await importer.getByText(new RegExp('^'+expectedRows.length+' baris valid')).waitFor();
    await importer.getByLabel('Bulan cutoff').selectOption('9');
    if(integrate){
      await importer.getByRole('checkbox',{name:/Integrasikan proyek operasional/}).check();
      await publicationImpact.getByText(impactText,{exact:true}).waitFor();
    }
    await publicationImpact.getByRole('heading',{name:'Pratinjau publikasi · September 2027 · revisi '+revision,exact:true}).waitFor();
    await importer.getByRole('checkbox',{name:/Saya telah memeriksa periode/}).check();
    const response=page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname==='/api/v1/projects/portfolio-snapshot/import');
    await importer.getByRole('button',{name:'Simpan snapshot',exact:true}).click();
    const result=await response;assert.equal(result.status(),201,await result.text());
    const saved=(await result.json()).snapshot;
    await importer.waitFor({state:'hidden'});
    await page.getByRole('button',{name:'Dashboard',exact:true}).click();
    await snapshot.getByRole('row').filter({has:page.getByRole('cell',{name:'QA-V133',exact:true})}).waitFor();
    assert.equal(saved.revision,revision);
    assert.deepEqual((await pool.query('SELECT source_values||source_extra_values AS values FROM portfolio_snapshot_rows WHERE snapshot_id=$1 ORDER BY source_row',[saved.id])).rows.map(row=>row.values),expectedRows);
    const download=await page.request.get(origin+'/api/v1/projects/master-project-history/'+saved.id+'/file');
    assert.equal(download.status(),200);assert.deepEqual(await download.body(),bytes);
    return saved;
  }
  const splitFirst=await publishSplit(splitBytes,'split-v133.xlsx',1);
  const splitExportEvent=page.waitForEvent('download');
  await projectHeader.getByRole('button',{name:'Ekspor Excel',exact:true}).click();
  const splitExport=await splitExportEvent;
  const splitExportBytes=await buffer(await splitExport.createReadStream());
  const exportedSplit=unzipSync(splitExportBytes);
  const splitStrings=strFromU8(exportedSplit['xl/sharedStrings.xml']);
  for(const name of ['Keterangan Minggu Lalu','Keterangan Saat Ini','Catatan SPK / PKS','QA Previous week','QA Current week','QA Contract note'])assert.ok(splitStrings.includes(name),name);
  const canonicalSplitValues=[...splitValues];canonicalSplitValues[0]=1;
  const splitSecond=await publishSplit(splitExportBytes,'split-export-v133.xlsx',2,false,[canonicalSplitValues]);
  assert.equal((await pool.query('SELECT snapshot_id FROM portfolio_active_publication')).rows[0].snapshot_id,splitSecond.id);
  assert.deepEqual((await pool.query('SELECT source_values||source_extra_values AS values FROM portfolio_snapshot_rows WHERE snapshot_id=$1',[splitFirst.id])).rows[0].values,splitValues);
  const integratedSplit=await publishSplit(splitBytes,'integrated-v133.xlsx',3,true);
  const integratedProject=(await pool.query("SELECT id FROM projects WHERE code='QA-V133'")).rows[0];
  assert.ok(integratedProject?.id);
  assert.equal((await pool.query('SELECT project_id FROM portfolio_snapshot_rows WHERE snapshot_id=$1',[integratedSplit.id])).rows[0].project_id,integratedProject.id);
  const integratedList=snapshot.locator('.portfolio-workbook-list');
  await assertUnifiedProjects();
  assert.equal(await page.getByRole('region',{name:'Ringkasan proyek operasional',exact:true}).count(),0);
  assert.equal(await page.getByRole('region',{name:'Target pendapatan korporat',exact:true}).count(),0);
  const integratedSearch=snapshot.getByRole('searchbox',{name:'Cari proyek portofolio',exact:true});
  await integratedSearch.fill('no matching project');
  await integratedSearch.press('Escape');
  assert.equal(await integratedSearch.inputValue(),'no matching project','Escape preserves the search driving the unified project list');
  assert.equal(await integratedSearch.getAttribute('aria-expanded'),'false');
  await integratedList.getByRole('button',{name:'Workbook split QA',exact:true}).waitFor({state:'hidden'});
  assert.equal(await integratedList.locator('table.data-table tbody tr').count(),0);
  await assertUnifiedProjects();
  await snapshot.getByRole('button',{name:'Reset filter portofolio',exact:true}).click();
  await integratedList.getByRole('button',{name:'Workbook split QA',exact:true}).waitFor();
  assert.equal(await integratedList.locator('table.data-table tbody tr').count(),1);
  assert.equal(await integratedList.getByRole('button',{name:'Proyek Bersama QA',exact:true}).count(),0,'A publication does not resurrect projects removed from active workflow membership');
  assert.equal(await page.getByRole('button',{name:'Tampilkan semua proyek operasional',exact:true}).count(),0);
  assert.equal(await page.getByRole('button',{name:'Ikuti hasil portofolio',exact:true}).count(),0);
  const integratedScope=await ok(await send('/api/project-workflow-scope'));
  assert.equal(integratedScope.constrained,true);
  assert.deepEqual(integratedScope.projectIds,[integratedProject.id]);
  assert.ok((await ok(await send('/api/projects'))).projects.some(item=>item.id===project.id),'Authorized historical projects remain available outside active workflow membership');
  // Phase 3: a complete two-project active workbook exercises order, linked
  // drawer navigation, current notes and canonical XLSX without modifying archives.
  const phase3First=[...splitValues];
  phase3First[8]='2027-01-01';phase3First[9]='2027-12-31';phase3First[13]=-0.001;
  const phase3Second=fixture('QA-V133-B','Workbook split QA B','Client B',2);
  phase3Second[8]='2027-01-01';phase3Second[9]='2027-12-31';phase3Second[10]=5;
  phase3Second[31]='QA Previous B';phase3Second.push('QA Current B','QA Contract B');
  const phase3Parts=unzipSync(splitBytes);
  phase3Parts['xl/worksheets/sheet1.xml']=strToU8('<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>'+xmlRow(1,splitHeaders)+xmlRow(2,phase3First)+xmlRow(3,phase3Second)+'</sheetData></worksheet>');
  const phase3Bytes=Buffer.from(zipSync(phase3Parts));
  const phase3Period=await publishSplit(phase3Bytes,'phase3-v133.xlsx',4,true,[phase3First,phase3Second],'1 terhubung · 0 perlu persetujuan UUID · 1 proyek baru · 0 konflik');
  await verifyPhase3ProjectParity({page,snapshot,projectHeader,pool,origin,period:phase3Period,sourceRows:[phase3First,phase3Second],originalBytes:phase3Bytes});
  await verifyPhase4ProjectScope({page,snapshot,projectHeader,pool,origin,period:phase3Period,restrictedUser:{email:members.rows[0].email,password}});
  assert.deepEqual(failures,[]);
  assert.deepEqual(startupErrors,[],'Uncaught browser errors throughout document workflow');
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
  await temporary.getByRole('button',{name:'Simpan kata sandi',exact:true}).click();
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
  if(originalStorageDir===undefined)delete process.env.STORAGE_DIR;else process.env.STORAGE_DIR=originalStorageDir;
  await rm(testStorage,{recursive:true,force:true});
}
