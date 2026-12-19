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
import {createApp} from '../backend/dist/app.j…27541 tokens truncated…ocator('article.paper');
      const excel=format==='Excel';
      const expectedPlan=excel?'Rp 12.345.678':'Rp 12,35 juta';
      const expectedActual=excel?'Rp 7.654.321':'Rp 7,65 juta';
      assert.ok((await paper.textContent()).includes(expectedPlan));
      assert.ok((await paper.textContent()).includes(expectedActual));
      assert.ok((await paper.textContent()).includes('Realisasi tercatat'));
      assert.match(await paper.textContent(),excel?/Nominal dalam Rupiah penuh/:/Nominal dalam Rp juta/);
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
    await pool.query('UPDATE projects SET revenue_forecast=$2,revenue_actual=$3 WHERE id=$1',[project.id,originalRevenue.revenue_forecast,originalRevenue.revenue_actual]);
  }
  await page.reload();
  await assertUnifiedProjects();
  await page.getByRole('button',{name:'Proyek Bersama QA',exact:true}).waitFor();
  await pool.query('INSERT INTO project_members(project_id,user_id) VALUES($1,$2)',[project.id,members.rows[0].id]);
  const send=(path,method='GET',data)=>page.request.fetch(origin+path,{method,headers:{Origin:origin},data});
  const ok=async response=>{assert.ok(response.ok(),await response.text());return response.json()};
  const mom=randomUUID();
  for(const [kind,id,data] of [
    ['mom',mom,{fields:{purpose:'Uji Notulen',attendeesInternal:'Internal QA',attendeesCustomer:'Pelanggan QA'},projectId:project.id,logo:'',photos:[],signatures:{},risks:[],followups:[]}],
    ['risk',randomUUID(),{fields:{date:'2026-12-01'},projectId:project.id,risks:[]}],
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
  await page.getByRole('button',{name:'Arsip proyek',exact:true}).click();
  const projectArchive=page.getByRole('dialog',{name:'Arsip proyek'});
  await projectArchive.getByRole('button',{name:'Pulihkan Proyek Bersama QA',exact:true}).click();
  await projectArchive.getByText('Arsip kosong.',{exact:true}).waitFor();
  await projectArchive.getByRole('button',{name:'Tutup',exact:true}).last().click();
  await page.getByRole('button',{name:'Proyek Bersama QA',exact:true}).waitFor();
  assert.equal((await pool.query('SELECT archived_at FROM projects WHERE id=$1',[project.id])).rows[0].archived_at,null);
  assert.equal((await ok(await send('/api/v1/documents/mom/'+mom))).version,1);
  assert.equal((await pool.query('SELECT count(*)::int AS n FROM project_members WHERE project_id=$1',[project.id])).rows[0].n,1);
  const group=await ok(await send('/api/v1/workspace/groups','POST',{name:'Pembaca QA',menus:['dashboard','projects','mom'],edit:false}));
  await ok(await send('/api/v1/workspace/users/'+members.rows[0].id,'PATCH',{groupId:group.id}));
  // Link only the QA fixture, leaving QA-W2 unlinked. Do not alter production data.
  await pool.query("UPDATE portfolio_snapshot_rows SET project_id=$1 WHERE project_code='QA-W1'",[project.id]);
  await page.getByRole('button',{name:'Dashboard',exact:true}).click();

  await snapshot.getByRole('button',{name:'Detail proyek '+project.code,exact:true}).waitFor();
  const linkedRow=snapshot.getByRole('row').filter({has:page.getByRole('button',{name:'Detail proyek '+project.code,exact:true})});
  await assertUnifiedProjects();
  await linkedRow.getByRole('cell',{name:project.code,exact:true}).click();
  await projectDetail.getByText('7,65',{exact:true}).first().waitFor();
  await projectDetail.getByRole('region',{name:'Keuangan 2027',exact:true}).waitFor();
  assert.equal(await projectDetail.getByRole('button',{name:'Ubah detail',exact:true}).count(),0);
  assert.equal(await page.getByRole('dialog',{name:'Detail proyek workbook'}).count(),0);
  await projectDetail.getByRole('button',{name:'Tutup',exact:true}).last().click();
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
  assert.deepEqual((await pool.query('SELECT last_week,current_week FROM project_weekly_notes WHERE project_id=$1',[project.id])).rows[0],{last_week:'QA Catatan lalu',current_week:'QA Catatan baru'});
  assert.deepEqual((await pool.query("SELECT * FROM portfolio_snapshot_rows WHERE project_code='QA-W1'")).rows,historicalBefore);
  await projectDetail.getByRole('button',{name:'Tutup',exact:true}).last().click();
  await page.getByRole('button',{name:'Dashboard',exact:true}).click();
  await snapshot.getByRole('button',{name:'Detail proyek '+project.code,exact:true}).click();
  await weekly.getByText('QA Catatan baru',{exact:true}).waitFor();
  await projectDetail.getByRole('button',{name:'Tutup',exact:true}).last().click();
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
  const rolloverDialog=page.getByRole('dialog',{name:'Pindahkan semua ke minggu lalu?',exact:true});
  const projectSearch=snapshot.getByRole('searchbox',{name:'Cari proyek portofolio',exact:true});
  // Published v133 project picker: the selected IDs constrain the same list,
  // drawer navigation and actual downloaded workbook, not just the search UI.
  await page.goto(origin+'/#projects');
  await page.getByRole('heading',{name:'Proyek',exact:true,level:1}).waitFor();
  await page.getByRole('button',{name:'Tambah proyek',exact:true}).first().click();
  await form.locator('input[name=name]').fill('Proyek Pilihan QA');
  await form.locator('select[name=pillarId]').selectOption('pilar-infrastruktur-jaringan');
  await form.getByRole('button',{name:'Simpan proyek'}).click();
  await form.waitFor({state:'hidden'});
  await page.getByRole('button',{name:'Dashboard',exact:true}).click();
  await currentList.getByRole('button',{name:'Proyek Pilihan QA',exact:true}).waitFor();
  const pickedProject=(await pool.query("SELECT id FROM projects WHERE name='Proyek Pilihan QA'")).rows[0];
  assert.ok(pickedProject?.id);
  const pickedRow=currentList.getByRole('row').filter({has:page.getByRole('button',{name:'Proyek Pilihan QA',exact:true})});
  await pickedRow.getByRole('button',{name:/^Detail proyek /}).waitFor();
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
  await page.getByRole('button',{name:'Arsipkan Proyek Pilihan QA',exact:true}).click();
  const temporaryArchive=page.getByRole('dialog',{name:'Hapus proyek dari daftar?',exact:true});
  await temporaryArchive.getByRole('button',{name:'Pindahkan ke arsip',exact:true}).click();
  await temporaryArchive.waitFor({state:'hidden'});
  const masterSearch=page.getByRole('searchbox',{name:'Cari proyek',exact:true});
  await masterSearch.fill('Nonexistent QA project');
  await page.getByRole('region',{name:'Daftar proyek',exact:true}).locator('tbody tr').first().waitFor({state:'hidden'});
  await rolloverButton.click();
  await rolloverDialog.getByText('1 proyek akan diperbarui. Keterangan minggu lalu pada 1 proyek akan diganti.',{exact:true}).waitFor();
  await rolloverDialog.getByRole('button',{name:'Batal',exact:true}).click();
  await rolloverDialog.waitFor({state:'hidden'});
  assert.equal((await pool.query('SELECT current_week FROM project_weekly_notes WHERE project_id=$1',[project.id])).rows[0].current_week,'QA Catatan baru');
  await rolloverButton.click();
  await rolloverDialog.waitFor({state:'visible'});
  const rollResponse=page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname==='/api/v1/projects/weekly-notes/rollover');
  await rolloverDialog.getByRole('button',{name:'Pindahkan semua',exact:true}).click();
  const rolled=await rollResponse;assert.equal(rolled.status(),200,await rolled.text());
  assert.deepEqual(await rolled.json(),{count:1});
  await rolloverDialog.waitFor({state:'hidden'});
  await page.waitForFunction(()=>{const b=[...document.querySelectorAll('button')].find(b=>b.textContent?.trim()==='Pindahkan semua ke minggu lalu');return Boolean(b?.disabled)});
  await masterSearch.fill('');
  assert.deepEqual((await pool.query('SELECT last_week,current_week FROM project_weekly_notes WHERE project_id=$1',[project.id])).rows[0],{last_week:'QA Catatan baru',current_week:''});
  assert.deepEqual((await pool.query("SELECT * FROM portfolio_snapshot_rows WHERE project_code='QA-W1'")).rows,historicalBefore);
  await page.getByRole('button',{name:'Dashboard',exact:true}).click();
  await snapshot.getByRole('button',{name:'Detail proyek '+project.code,exact:true}).click();
  await weekly.getByText('QA Catatan baru',{exact:true}).waitFor();
  assert.equal(await weekly.locator('dd').last().innerText(),'—');
  await projectDetail.getByRole('button',{name:'Tutup',exact:true}).last().click();
  for(const [index,member] of members.rows.entries()){
    const memberPage=await browser.newPage();
    await memberPage.goto(origin);
    await memberPage.locator('#login-id').fill(member.email);
    await memberPage.locator('#login-password').fill(password);
    await memberPage.getByRole('button',{name:'Masuk',exact:true}).click();
    await memberPage.getByRole('button',{name:'Dashboard',exact:true}).click();
    await memberPage.getByRole('heading',{name:'Daftar proyek',exact:true}).waitFor();
    await memberPage.getByRole('region',{name:'Daftar proyek',exact:true}).waitFor();
    assert.equal(await memberPage.getByRole('button',{name:'Kelola proyek operasional',exact:true}).count(),0,'Users without an accessible portfolio retain direct operational access');
    if(index===0)assert.equal(await memberPage.getByRole('region',{name:'Snapshot portofolio keuangan',exact:true}).count(),0,'Finance capability is still required for the portfolio');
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
    const row=memberPage.getByText('Proyek Bersama QA',{exact:true});
    if(index===0)await row.first().waitFor();
    else assert.equal(await row.count(),0);
    // Picker options come exclusively from the authenticated project list.
    const memberSearch=memberPage.getByRole('searchbox',{name:'Cari dalam daftar proyek',exact:true});
    await memberSearch.fill('Proyek Bersama QA');
    const memberOptions=memberPage.locator('.projects-panel .portfolio-multi-options');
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
  const financeGroup=(await pool.query("SELECT id FROM access_groups WHERE name='Manajer PMO' AND 'finance'=ANY(menus)")).rows[0];
  assert.ok(financeGroup,'Expected built-in Finance-enabled Manajer PMO group');
  for(const [index,member] of members.rows.entries()){
    const previousGroup=(await pool.query('SELECT access_group_id FROM users WHERE id=$1',[member.id])).rows[0].access_group_id;
    await pool.query('UPDATE users SET access_group_id=$1 WHERE id=$2',[financeGroup.id,member.id]);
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
      await memberSnapshot.getByRole('button',{name:'Detail proyek '+project.code,exact:true}).waitFor();
      assert.equal(await memberPage.getByRole('button',{name:'Kelola proyek operasional',exact:true}).count(),0);
      assert.equal(await memberOperational.count(),0,'Finance-enabled manager has one unified project list');
      await memberSnapshot.getByRole('button',{name:'Proyek Bersama QA',exact:true}).click();
      const managerDetail=memberPage.getByRole('dialog',{name:'Detail proyek',exact:true});
      await managerDetail.getByRole('heading',{name:'Proyek Bersama QA',exact:true}).waitFor();
      await managerDetail.getByRole('button',{name:'Tutup',exact:true}).last().click();
      await managerDetail.waitFor({state:'hidden'});
      assert.equal(await memberPage.locator('main table.data-table:visible').count(),1);
      await memberSnapshot.getByRole('button',{name:'Detail proyek '+project.code,exact:true}).waitFor();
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
      await memberSnapshot.getByRole('button',{name:'Detail proyek '+project.code,exact:true}).waitFor();
      assert.equal(await memberSnapshot.getByRole('button',{name:'Detail proyek QA-W2',exact:true}).count(),0);
      const memberAchievement=memberSnapshot.locator('[data-portfolio-metric]').filter({has:memberPage.getByText('Capaian target periode',{exact:true})}).locator('strong');
      assert.equal(await memberAchievement.innerText(),'—','Partial ACL cannot expose corporate achievement');
      const memberStatus=memberSnapshot.getByRole('region',{name:'Status operasional',exact:true});
      assert.equal(await memberStatus.getByRole('button',{name:'Status proyek · Aktif',exact:true}).locator('strong').innerText(),'1 · 100%');
      assert.equal(await memberStatus.getByRole('button',{name:'Status penagihan · Tidak',exact:true}).isDisabled(),true);
      assert.equal(await memberStatus.getByRole('button',{name:'Kelengkapan dokumen · PKS',exact:true}).locator('strong').innerText(),'0 · 0%');
      const memberPeriod=memberSnapshot.getByRole('region',{name:'BA per periode',exact:true});
      const memberMonth=memberPeriod.getByRole('button',{name:'BA · Bulan ini (Februari)',exact:true});
      const memberYear=memberPeriod.getByRole('button',{name:'BA · Sampai dengan Desember 2027',exact:true});
      assert.equal(await memberMonth.locator('strong').innerText(),'—');
      assert.equal(await memberMonth.isDisabled(),true);
      assert.equal(await memberYear.locator('strong').innerText(),'10');
      assert.equal(await memberYear.isEnabled(),true);
      assert.equal(await memberSnapshot.getByRole('region',{name:'Invoice bulanan workbook',exact:true}).count(),0);
      const linked=memberSnapshot.getByRole('row').filter({has:memberPage.getByRole('button',{name:'Detail proyek '+project.code,exact:true})});
      await linked.getByRole('cell',{name:project.code,exact:true}).click();
      const memberDrawer=memberPage.getByRole('dialog',{name:'Detail proyek',exact:true});
      await memberDrawer.waitFor();
      const july=memberDrawer.getByRole('table',{name:'Rincian invoice bulanan 2027',exact:true}).getByRole('row',{name:/^Juli /});
      assert.equal(await july.getByRole('cell').innerText(),'10');
      assert.equal(await memberPage.getByRole('dialog',{name:'Detail proyek workbook'}).count(),0);
      await memberDrawer.getByRole('button',{name:'Tutup',exact:true}).last().click();
    }else{
      assert.equal(await memberSnapshot.getByRole('button',{name:'Detail proyek '+project.code,exact:true}).count(),0);
      assert.equal(await memberSnapshot.getByRole('button',{name:'Detail proyek QA-W2',exact:true}).count(),0);
      assert.equal(await memberPage.getByRole('dialog',{name:'Detail proyek',exact:true}).count(),0);
    }
    }finally{
      await memberPage.close();
      await pool.query('UPDATE users SET access_group_id=$1 WHERE id=$2',[previousGroup,member.id]);
    }
  }
  await page.getByRole('button',{name:'Notulen (MOM)',exact:true}).first().click();
  await page.getByRole('button',{name:/Arsip dokumen/}).click();
  const archive=page.getByRole('dialog',{name:'Arsip dokumen'});
  // The archive button's accessible name includes its title AND draft/date metadata.
  const savedMom=archive.getByRole('button',{name:/^Uji Notulen\s+Draf\s*·/});
  await savedMom.waitFor({state:'visible'});
  assert.equal(await savedMom.count(),1);
  await savedMom.click();
  await archive.waitFor({state:'hidden'});
  await page.getByRole('button',{name:'Riwayat versi',exact:true}).click();
  const history=page.getByRole('dialog',{name:'Riwayat versi'});
  const summary=history.locator('summary').filter({hasText:/^Versi 1\s*·\s*Disimpan/});
  await summary.waitFor({state:'visible'});
  assert.equal(await summary.count(),1);
  const revisionRow=summary.locator('..');
  assert.equal(await revisionRow.evaluate(el=>el.tagName),'DETAILS');
  await summary.click();
  const savedContent=revisionRow.locator('pre');
  await savedContent.waitFor({state:'visible'});
  const storedFields=JSON.parse(await savedContent.innerText()).fields;
  assert.equal(storedFields.purpose,'Uji Notulen');
  assert.equal(storedFields.attendeesInternal,'Internal QA');
  assert.equal(storedFields.attendeesCustomer,'Pelanggan QA');
  await history.getByRole('button',{name:'Tutup',exact:true}).click();
  await history.waitFor({state:'hidden'});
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
  for(const title of ['Rapat korporat','Penunjukan PM','Daftar risiko','Operasional','Notulen (MOM)','BAST','Lesson Learned','Pengaturan']){
    await page.getByRole('button',{name:title,exact:true}).first().click();
    await page.locator('main').waitFor();
    await page.getByRole('heading',{name:title,exact:true}).first().waitFor();
    await capture('module-'+['Rapat korporat','Penunjukan PM','Daftar risiko','Operasional','Notulen (MOM)','BAST','Lesson Learned','Pengaturan'].indexOf(title));
    if(title==='Daftar risiko'){
      const author=page.getByRole('button',{name:/^Disusun oleh:/});
      await author.click();
      const authorList=page.getByRole('listbox',{name:'Disusun oleh',exact:true});
      const selectedAuthor=authorList.getByRole('option',{selected:true});
      await selectedAuthor.waitFor();
      const authorName=await selectedAuthor.innerText();
      assert.ok(await authorList.getByRole('option').count()>1);
      const searchAuthor=page.getByRole('combobox',{name:'Cari disusun oleh',exact:true});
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
  for(const template of ['BAST Pekerjaan','Laporan Monitoring PDN','Pernyataan Verifikasi PDN']){
    await page.getByRole('tab',{name:template,exact:true}).click();
    const title='QA '+template;
    const details={
      'Nama pekerjaan':title,
      'Tanggal dokumen':'30/11/2026',
      'Kota penandatanganan':'Jakarta',
      'Nama penanda tangan':'Penguji Penyedia',
      'Jabatan penanda tangan':'Manajer Proyek',
      ...(template==='BAST Pekerjaan'?{
        'Awal periode pekerjaan':'01/11/2026',
        'Akhir periode pekerjaan':'30/11/2026',
        'Perusahaan Pihak Pertama':'PT Pelanggan Sintetis',
        'Penanda tangan Pihak Pertama':'Penguji Pelanggan',
        'Jabatan Pihak Pertama':'Manajer Pengujian',
      }:{
        'PDN komitmen (%)':'80',
        ...(template==='Laporan Monitoring PDN'?{'Progres pekerjaan (%)':'75','PDN capaian sementara (%)':'82'}:{'PDN hasil verifikasi (%)':'84'}),
      }),
    };
    const editor=page.getByRole('region',{name:'Isi dokumen',exact:true});
    for(const [label,value] of Object.entries(details))await editor.getByRole('textbox',{name:label,exact:true}).fill(value);
    if(template==='BAST Pekerjaan'){
      await page.getByRole('textbox',{name:'Total tagihan (Rp)',exact:true}).first().fill('1234567');
      await page.locator('.bast-paper tbody').getByText('Rp 1.234.567',{exact:true}).first().waitFor();
    }
    const pendingSave=page.waitForResponse(r=>r.request().method()==='PUT'&&new URL(r.url()).pathname.startsWith('/api/v1/documents/bast/'));
    await page.getByRole('button',{name:'Simpan draf',exact:true}).click();
    const response=await pendingSave;
    assert.equal(response.status(),200,await response.text());
    const row=await response.json();
    assert.equal(row.version,1);assert.equal(row.data.fields.work,title);
    if(template==='BAST Pekerjaan')assert.equal(row.data.billing[0].amount,'1.234.567');
    await page.getByText('Draf BAST disimpan.',{exact:true}).waitFor();
    savedBast.push({template,title,row});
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
  await page.reload();
  await page.getByRole('button',{name:'BAST',exact:true}).first().click();
  for(const {template,title,row} of savedBast){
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
    assert.equal(await page.getByRole('tab',{name:template,exact:true}).getAttribute('aria-selected'),'true');
    assert.equal(await page.getByRole('textbox',{name:'Nama pekerjaan',exact:true}).inputValue(),title);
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
  await page.getByRole('textbox',{name:'Nama pekerjaan',exact:true}).fill(last.title+' revised');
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
    await page.locator('.page-heading').getByRole('button',{name:'Impor Excel',exact:true}).click();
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
    await snapshot.getByRole('button',{name:'Detail proyek QA-V133',exact:true}).waitFor();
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
