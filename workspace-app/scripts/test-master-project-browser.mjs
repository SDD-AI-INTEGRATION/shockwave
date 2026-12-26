// Run from workspace-app with Playwright installed locally or PLAYWRIGHT_MODULE set to its package path.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {createServer} from 'vite';
const require=createRequire(import.meta.url);
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const fixture='/@fs/'+resolve('scripts/fixtures/master-projects.tsx').replaceAll('\\','/');
const server=await createServer({mode:'self-hosted',server:{host:'127.0.0.1',port:0,strictPort:true},plugins:[{name:'master-project-test-page',configureServer(server){server.middlewares.use('/__master-project-test',async(req,res)=>{res.setHeader('Content-Type','text/html');res.end(await server.transformIndexHtml('/__master-project-test','<!doctype html><html><body><div id="root"></div><script type="module" src="'+fixture+'"></script></body></html>'));});}}]});
let browser;
try{
  await server.listen();
  const origin='http://127.0.0.1:'+server.httpServer.address().port;
  browser=await chromium.launch({headless:true});
  const page=await browser.newPage({viewport:{width:1440,height:900}});
  const snapshot={id:'synthetic-snapshot',year:2026,month:12,revision:1,created_at:'2026-12-26T00:00:00.000Z',is_active:true};
  const workbookRow=(id,alias,ordinal)=>{
    const source_values=Array(34).fill(null);source_values[2]='Workbook '+id;source_values[3]=alias;source_values[4]='Contoh A';source_values[5]='Divisi Uji';source_values[6]='IT Infrastructure';source_values[24]='Aktif';source_values[30]='BAU';
    return {source_row:ordinal,project_code:'QA-'+ordinal,project_id:id,link_state:'linked',source_values,contract_amount:'123456789',actual_amount:'1234567',monthly_amounts:Array(12).fill('1234567'),paid_through_cutoff:'1234567'};
  };
  const rows=[workbookRow('synthetic-a','SYNTHETIC_AUTHORIZED_ALIAS',2),workbookRow('synthetic-outside','SYNTHETIC_FORBIDDEN_ALIAS',3)];
  const directory={
    units:[
      {id:'unit-pmo',kind:'unit',name:'Project Management Office',code:'PMO',active:true},
      {id:'unit-ops',kind:'unit',name:'Operations',code:'OPS',active:true},
      {id:'unit-inactive',kind:'unit',name:'Inactive Department',code:'OLD',active:false}
    ],
    groups:[
      {id:'role-pmo',name:'Manager PMO',unitId:'unit-pmo',menus:['projects'],edit:true},
      {id:'role-ops',name:'Staff Operations',unitId:'unit-ops',menus:['projects'],edit:true},
      {id:'workspace-super-admin',name:'Super Admin',builtin:true,menus:['projects'],edit:true}
    ],
    people:[{id:'fixture-user',name:'Synthetic Person',email:'synthetic@example.test',unitId:'unit-pmo',groupId:'role-pmo'}]
  };
  await page.route('**/api/v1/**',async route=>{
    assert.equal(route.request().method(),'GET');
    const path=new URL(route.request().url()).pathname;
    const json=path.endsWith('/portfolio-periods')?[snapshot]:path.endsWith('/portfolio-snapshot')?{snapshot,scope:'visible',rows}:path.endsWith('/workspace')?directory:{};
    await route.fulfill({json});
  });
  const errors=[]; page.on('pageerror',error=>errors.push(error.message));
  for(const finance of [false,true]){
    await page.goto(origin+'/__master-project-test?finance='+(finance?'1':'0'));
    const heading=page.locator('.page-heading').filter({has:page.getByRole('heading',{name:'Proyek',exact:true})});
    await heading.getByRole('button',{name:'Excel',exact:true}).click();
    const excelMenu=heading.getByRole('menu',{name:'Excel',exact:true});
    assert.equal(await excelMenu.getByRole('menuitem',{name:'Impor Excel',exact:true}).count(),finance?1:0,'Only admin may import');
    assert.equal(await excelMenu.getByRole('menuitem',{name:'Unduh data proyek (.xlsx)',exact:true}).count(),1);
    assert.equal(await excelMenu.getByRole('menuitem',{name:'Unduh template kosong (.xlsx)',exact:true}).count(),1);
    if(finance){
      await excelMenu.getByRole('menuitem',{name:'Impor Excel',exact:true}).click();
      const importer=page.getByRole('dialog',{name:'Impor Excel'});
      await importer.waitFor();
      await importer.getByLabel('Jenis impor',{exact:true}).selectOption('operational');
      await importer.getByRole('button',{name:'Unduh template proyek operasional',exact:true}).waitFor();
      await importer.getByRole('button',{name:'Tutup',exact:true}).first().click();
      await importer.waitFor({state:'hidden'});
    }else await page.keyboard.press('Escape');
    const table=page.getByRole('region',{name:'Daftar proyek'}).getByRole('table');
    await table.getByText('Synthetic A',{exact:true}).waitFor();
    const headers=()=>table.locator('thead th').allTextContents();
    const present=await headers();
    for(const label of ['Project Desc','Nomor proyek','Dept','Subpilar','Periode awal','Periode akhir','Project Manager','Sales','Tindakan'])assert.ok(present.some(text=>text.includes(label)),label+' missing');
    for(const label of ['Realisasi revenue','Kontrak porsi','Jan','Risk'])assert.equal(present.some(text=>text.includes(label)),finance,label+' exposure');
    if(finance){try{await table.getByText('SYNTHETIC_AUTHORIZED_ALIAS',{exact:true}).waitFor({timeout:6000})}catch(e){console.error('DEBUG',errors,await page.locator('body').innerText());throw e}}
    else assert.equal(await table.getByText('SYNTHETIC_AUTHORIZED_ALIAS',{exact:true}).count(),0);
    assert.equal(await table.getByText('SYNTHETIC_FORBIDDEN_ALIAS',{exact:true}).count(),0);
    assert.equal(await table.getByText('Synthetic B',{exact:true}).count(),1,'Unmatched operational project preserved');
    await page.getByRole('button',{name:/Atur kolom/}).click();
    const dialog=page.getByRole('dialog');
    const sales=dialog.getByRole('checkbox',{name:'Sales',exact:true});
    assert.ok(await sales.isChecked()); await sales.uncheck();
    await dialog.getByRole('button',{name:'Terapkan'}).click();
    assert.ok(!(await headers()).some(text=>text.includes('Sales')));
    await page.getByRole('button',{name:/Atur kolom/}).click();
    const before=await dialog.getByRole('region',{name:'Urutan kolom'}).locator('.project-table-column-order').allTextContents();
    const handles=dialog.locator('.data-table-column-grip');
    await handles.nth(0).dragTo(dialog.locator('.project-table-column-order').nth(2),{targetPosition:{x:12,y:25}});
    const after=await dialog.getByRole('region',{name:'Urutan kolom'}).locator('.project-table-column-order').allTextContents();
    assert.notDeepEqual(before,after);
    await dialog.getByRole('button',{name:'Terapkan'}).click();
    const reordered=await headers(); assert.notDeepEqual(reordered,present.filter(text=>!text.includes('Sales')));
    assert.equal(await page.getByRole('button',{name:'Lihat full view'}).count(),0,'Master Project Full View is intentionally removed');
    await page.reload(); await table.getByText('Synthetic A',{exact:true}).waitFor(); if(finance)await table.getByText('SYNTHETIC_AUTHORIZED_ALIAS',{exact:true}).waitFor();
    assert.deepEqual(await headers(),reordered,'Layout persisted after reload');
  }
  // Dashboard keeps its Full View; only Master Projects removed the control.
  await page.goto(origin+'/__master-project-test?finance=1&dashboard=1');
  const dashboardFull=page.getByRole('button',{name:'Lihat full view',exact:true});
  await dashboardFull.waitFor();await dashboardFull.click();
  const dashboardBack=page.getByRole('button',{name:'Kembali ke dashboard',exact:true});
  assert.equal(await dashboardBack.getAttribute('aria-pressed'),'true');
  await page.keyboard.press('Escape');await dashboardFull.waitFor();
  assert.equal(await dashboardFull.getAttribute('aria-pressed'),'false');
  // The actual Add Project editor uses searchable select and retains PM scope.
  await page.goto(origin+'/__master-project-test?finance=1');
  await page.getByRole('button',{name:'Tambah Proyek',exact:true}).click();
  const createProject=page.getByRole('dialog',{name:'Tambah Proyek',exact:true});
  const pillar=createProject.locator('select[name=pillarId]');
  await pillar.click();await createProject.getByRole('combobox',{name:'Cari pilar',exact:true}).fill('software');
  await createProject.getByRole('listbox',{name:'Pilar',exact:true}).getByRole('option',{name:'Software Development',exact:true}).click();
  assert.equal(await pillar.inputValue(),'pilar-solusi-aplikasi');
  const projectDept=createProject.locator('select[name=departmentId]');
  await projectDept.click();await createProject.getByRole('combobox',{name:'Cari department pemegang proyek',exact:true}).fill('operations');
  await createProject.getByRole('listbox',{name:'Department pemegang proyek',exact:true}).getByRole('option',{name:/Operations/}).click();
  assert.equal(await projectDept.inputValue(),'unit-ops');
  await createProject.getByRole('button',{name:/^Project Manager:/}).click();
  const pmOptions=createProject.getByRole('listbox',{name:'Project Manager',exact:true});
  assert.equal(await pmOptions.getByRole('option',{name:'PM PMO',exact:true}).count(),0);
  await pmOptions.getByRole('option',{name:'PM Operations',exact:true}).click();
  await createProject.locator('select[name=status]').click();
  await createProject.getByRole('combobox',{name:'Cari status proyek',exact:true}).fill('selesai');
  await createProject.getByRole('listbox',{name:'Status proyek',exact:true}).getByRole('option',{name:'Selesai',exact:true}).click();
  assert.deepEqual(await createProject.locator('form').evaluate(form=>{const data=new FormData(form);return [data.get('pillarId'),data.get('departmentId'),data.get('pmId'),data.get('status')]}),['pilar-solusi-aplikasi','unit-ops','pm-ops','Selesai']);
  // Discard without sending any project mutation.
  await page.goto(origin+'/__master-project-test?settings=1');
  // Real Add/Edit User forms, with a synthetic directory and no mutations.
  await page.goto(origin+'/__master-project-test?settings=1');
  await page.getByRole('button',{name:'Tambah Pengguna',exact:true}).click();
  const add=page.getByRole('dialog',{name:'Tambah Pengguna',exact:true});
  const department=add.locator('select[name=unitId]');
  const role=add.locator('select[name=groupId]');
  assert.equal(await role.isDisabled(),true,'Role is unavailable until Department chosen');
  await department.click();
  const deptSearch=add.getByRole('combobox',{name:'Cari department',exact:true});
  const deptList=add.getByRole('listbox',{name:'Department',exact:true});
  await deptSearch.fill('inactive');
  assert.equal(await deptList.getByRole('option',{name:'Inactive Department',exact:true}).count(),0,'Inactive Department not exposed');
  await deptSearch.fill('management');
  await deptList.getByRole('option',{name:'Project Management Office',exact:true}).click();
  assert.equal(await department.inputValue(),'unit-pmo');
  assert.equal(await role.isEnabled(),true);
  await role.focus();
  await role.press('ArrowDown');
  const roleSearch=add.getByRole('combobox',{name:'Cari role akses',exact:true});
  const roleList=add.getByRole('listbox',{name:'Role akses',exact:true});
  assert.equal(await roleList.getByRole('option',{name:'Staff Operations',exact:true}).count(),0,'Different Department role is excluded');
  assert.equal(await roleList.getByRole('option',{name:'Super Admin',exact:true}).count(),1,'Existing explicit Super Admin option is preserved');
  await roleSearch.fill('manager');
  await roleSearch.press('Enter');
  assert.equal(await role.inputValue(),'role-pmo');
  assert.deepEqual(await add.locator('form').evaluate(form=>{const data=new FormData(form);return [data.get('unitId'),data.get('groupId'),data.getAll('unitId').length,data.getAll('groupId').length]}),['unit-pmo','role-pmo',1,1]);
  await department.click();await deptSearch.fill('operations');await deptList.getByRole('option',{name:'Operations',exact:true}).click();
  assert.equal(await department.inputValue(),'unit-ops');
  assert.equal(await role.inputValue(),'','Changing Department resets Role');
  assert.equal(await role.evaluate(field=>field.validity.valueMissing),true,'Required Role validates natively');
  await role.click();await roleSearch.fill('staff');
  await roleSearch.press('Escape');await roleList.waitFor({state:'hidden'});
  assert.equal(await role.inputValue(),'','Escape never selects an option');
  await role.selectOption('role-ops');
  assert.equal(await role.inputValue(),'role-ops');
  await add.getByRole('button',{name:'Tutup',exact:true}).click();await add.waitFor({state:'hidden'});
  await page.getByRole('button',{name:'Ubah data Synthetic Person',exact:true}).click();
  const edit=page.getByRole('dialog',{name:'Ubah data pengguna',exact:true});
  assert.equal(await edit.locator('select[name=unitId]').inputValue(),'unit-pmo');
  assert.equal(await edit.locator('select[name=groupId]').inputValue(),'role-pmo');
  await edit.locator('select[name=unitId]').click();
  await edit.getByRole('combobox',{name:'Cari department',exact:true}).fill('operations');
  await edit.getByRole('listbox',{name:'Department',exact:true}).getByRole('option',{name:'Operations',exact:true}).click();
  assert.equal(await edit.locator('select[name=groupId]').inputValue(),'');
  await edit.locator('select[name=groupId]').click();
  const editRoles=edit.getByRole('listbox',{name:'Role akses',exact:true});
  assert.equal(await editRoles.getByRole('option',{name:'Manager PMO',exact:true}).count(),0);
  await edit.getByRole('combobox',{name:'Cari role akses',exact:true}).fill('staff');
  await editRoles.getByRole('option',{name:'Staff Operations',exact:true}).click();
  assert.deepEqual(await edit.locator('form').evaluate(form=>{const data=new FormData(form);return [data.get('unitId'),data.get('groupId')]}),['unit-ops','role-ops']);
  await edit.getByRole('button',{name:'Tutup',exact:true}).click();await edit.waitFor({state:'hidden'});
  // The iframe's real report editor is separate from React. Open synthetic data
  // locally, search issue-entry choices and preserve week-navigation semantics.
  const legacy=await browser.newPage({viewport:{width:1200,height:900}});
  legacy.on('pageerror',error=>errors.push(error.message));
  await legacy.goto(origin+'/fase-1/operations.html?project=P001&tab=report');
  await legacy.waitForFunction(()=>Boolean(window.PMO_AKSEL));
  await legacy.evaluate(()=>window.PMO_AKSEL.navigate('report'));
  const week=legacy.getByRole('combobox',{name:'Report week',exact:true});
  await week.waitFor();
  assert.equal(await week.getAttribute('aria-expanded'),null,'Week navigator remains native');
  await legacy.locator('[data-report-add=issues]').click();
  const category=legacy.locator('label.rp-field').filter({has:legacy.getByText('Category',{exact:true})}).locator('select');
  await category.waitFor();
  const categoryOptions=await category.locator('option').evaluateAll(options=>options.filter(option=>!option.disabled&&option.value).map(option=>({value:option.value,label:option.label})));
  assert.ok(categoryOptions.length>1);
  const categoryChoice=categoryOptions.find(option=>option.value!==categoryOptions[0].value);
  await category.click();
  const legacyCategorySearch=legacy.getByRole('combobox',{name:'Cari Category',exact:true});
  await legacyCategorySearch.fill(categoryChoice.label);
  await legacy.getByRole('listbox',{name:'Category',exact:true}).getByRole('option',{name:categoryChoice.label,exact:true}).click();
  await legacy.waitForFunction(value=>[...document.querySelectorAll('label.rp-field')].find(label=>label.querySelector('span')?.textContent.trim()==='Category')?.querySelector('select')?.value===value,categoryChoice.value);
  const statusField=legacy.locator('label.rp-field').filter({has:legacy.getByText('Status',{exact:true})}).locator('select');
  const statusOptions=await statusField.locator('option').evaluateAll(options=>options.filter(option=>!option.disabled&&option.value).map(option=>({value:option.value,label:option.label})));
  assert.ok(statusOptions.length>1);
  const statusChoice=statusOptions.find(option=>option.value!==statusOptions[0].value);
  await statusField.focus();await statusField.press('ArrowDown');
  const legacyStatusSearch=legacy.getByRole('combobox',{name:'Cari Status',exact:true});
  await legacyStatusSearch.fill(statusChoice.label);await legacyStatusSearch.press('Enter');
  await legacy.waitForFunction(value=>[...document.querySelectorAll('label.rp-field')].find(label=>label.querySelector('span')?.textContent.trim()==='Status')?.querySelector('select')?.value===value,statusChoice.value);
  await statusField.click();await legacyStatusSearch.press('Escape');
  assert.equal(await statusField.inputValue(),statusChoice.value,'Escape does not modify selected issue status');
  await legacy.evaluate(()=>window.postMessage({type:'shockwave-operations-access',readonly:true},location.origin));
  await legacy.waitForFunction(()=>document.body.classList.contains('read-only'));
  assert.equal(await statusField.isDisabled(),true,'Read-only report dropdown stays disabled');
  assert.equal(await legacy.locator('.ops-select-search').count(),0);
  await legacy.close();
  assert.deepEqual(errors,[]);
  console.log('Master Projects role/columns/persistence; searchable Add/Edit User, Add Project, Dashboard Full View retained; legacy report Category/Status search and read-only behavior passed.');
}finally{await browser?.close();await server.close();}
