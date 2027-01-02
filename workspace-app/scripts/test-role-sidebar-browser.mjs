import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createServer} from 'vite';
const require=createRequire(import.meta.url);
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const server=await createServer({mode:'self-hosted',server:{host:'127.0.0.1',port:53171,strictPort:true}});
let browser;
try{
  await server.listen();
  const origin='http://127.0.0.1:'+server.httpServer.address().port;
  browser=await chromium.launch({headless:true});
  const page=await browser.newPage({viewport:{width:1440,height:900}});
  const unit={id:'qa-pmo',kind:'unit',name:'Project Management Office',code:'PMO',active:true};
  const directory={units:[unit],people:[],groups:[
    {id:'workspace-super-admin',name:'Super Admin',unitId:unit.id,builtin:true,menus:['dashboard'],edit:true,permissions:{dashboard:['read']}},
    {id:'workspace-admin',name:'Administrator PMO',unitId:unit.id,builtin:true,menus:['dashboard'],edit:true,permissions:{dashboard:['read']}},
    {id:'qa-role',name:'QA Role',unitId:unit.id,menus:['projects'],edit:true,permissions:{projects:['read','update']},dataScope:'assigned_pm_sales',pmoAuthority:'staff'},
  ]};
  let admin=true;const preferences={collapsed:false,theme:'light',accent:'shockwave'};
  const writes=[];
  await page.route('**/api/**',async route=>{
    const request=route.request(),path=new URL(request.url()).pathname,method=request.method();
    if(method!=='GET'){
      const body=request.postDataJSON();
      writes.push({path,method,body});
      if(path==='/api/auth/workspace-preferences'&&method==='PATCH'){Object.assign(preferences,body);return route.fulfill({json:preferences});}
      if(path==='/api/v1/workspace/groups/qa-role'&&method==='DELETE'){directory.groups=directory.groups.filter(group=>group.id!=='qa-role');return route.fulfill({json:{success:true}});}
      return route.fulfill({status:403,json:{message:'Unexpected mutation in fixture'}});
    }
    const json=path==='/api/auth/me'?{user:{id:'qa-session',name:'QA Admin',email:'qa@example.test',role:admin?'admin':'pm',must_change_password:false,...(admin?{}:{access_group:{name:'Read only',menus:['dashboard'],edit:false,permissions:{dashboard:['read']}}})}}:
      path==='/api/auth/methods'?{google:false,passkey:false}:path==='/api/auth/workspace-preferences'?preferences:path==='/api/auth/sessions'?{sessions:[]}:
      path==='/api/projects'?{projects:[]}:path==='/api/project-workflow-scope'?{constrained:false,projectIds:[],version:0}:path==='/api/meetings'?{meetings:[]}:
      path==='/api/v1/projects/catalog'?{pmId:[],salesId:[],customerId:[],departments:[]}:path==='/api/v1/workspace'?directory:
      path==='/api/v1/projects/portfolio-periods'?[]:{};
    await route.fulfill({json});
  });
  await page.goto(origin+'/#account');
  const rail=page.getByRole('complementary',{name:'Navigasi utama'});
  const toggle=page.locator('.rail-toggle'),brand=rail.locator('.brand img'),search=page.getByRole('button',{name:'Cari proyek atau halaman'});
  await toggle.waitFor({state:'visible'});
  const foundation=await page.evaluate(async()=>{
    await document.fonts.ready;
    const geist=await document.fonts.load('400 14px "Geist Variable"','Shockwave');
    const root=getComputedStyle(document.documentElement),rail=getComputedStyle(document.querySelector('.rail')),top=getComputedStyle(document.querySelector('.topbar'));
    return {font:root.fontFamily,fontLoaded:geist.length>0&&geist.every(face=>face.status==='loaded'),mono:root.getPropertyValue('--font-mono-ui'),spacing:['1','2','3','4','6'].map(k=>root.getPropertyValue('--space-'+k).trim()),rail:rail.backgroundColor,top:top.backgroundColor};
  });
  assert.match(foundation.font,/Geist Variable/);assert.ok(foundation.fontLoaded);assert.match(foundation.mono,/Geist Mono/);assert.deepEqual(foundation.spacing,['4px','8px','12px','16px','24px']);assert.equal(foundation.rail,foundation.top);
  assert.ok(await rail.locator('svg.nav-icon').count()>0,'Lucide nav icons are rendered');

  async function adjacent(){
    assert.equal(await toggle.count(),1);assert.equal(await rail.locator('.rail-toggle').count(),0);
    assert.equal(await toggle.locator('xpath=..').getAttribute('class'),'topbar-leading');
    const query=await search.boundingBox(),button=await toggle.boundingBox(),assistant=await page.getByRole('button',{name:'Tanya AI',exact:true}).boundingBox();
    assert.ok(query&&button&&assistant&&button.x+button.width<=query.x+1&&assistant.x>=query.x+query.width-1,'toggle stays in left navigation area before search and Tanya AI');
    assert.ok(Math.abs((query.y+query.height/2)-(button.y+button.height/2))<2,'toggle shares global topbar baseline');
    assert.equal(await brand.isVisible(),true);
  }
  await adjacent();assert.equal(await toggle.getAttribute('aria-expanded'),'true');
  await page.getByRole('button',{name:'Tanya AI',exact:true}).click();
  const assistant=page.getByRole('complementary',{name:'Tanya AI',exact:true});await assistant.waitFor();
  assert.ok((await assistant.boundingBox()).width>=480);
  assert.equal(await assistant.locator('details.assistant-prompt-menu').count(),0);
  const prompt=assistant.getByRole('button',{name:/Hitung proyek/});await prompt.waitFor();await prompt.click();
  assert.equal(await assistant.getByRole('textbox',{name:'Pesan',exact:true}).inputValue(),'Berapa jumlah proyek?');
  assert.equal(writes.length,0,'Choosing a prompt must not send it automatically');
  await assistant.getByRole('button',{name:'Tutup asisten',exact:true}).click();await assistant.waitFor({state:'hidden'});
  await toggle.focus();await toggle.press('Enter');await page.waitForFunction(()=>document.querySelector('.app-shell').classList.contains('rail-collapsed'));
  await page.waitForTimeout(400);await adjacent();assert.equal(await toggle.getAttribute('aria-expanded'),'false');assert.equal(await toggle.evaluate(el=>el===document.activeElement),true);
  await toggle.press('Space');await page.waitForFunction(()=>!document.querySelector('.app-shell').classList.contains('rail-collapsed'));await page.waitForTimeout(400);await adjacent();
  assert.deepEqual(writes.map(w=>w.body.collapsed),[true,false]);
  await page.setViewportSize({width:390,height:780});
  const mobileOpen=page.getByRole('button',{name:'Buka navigasi'}),mobileClose=page.getByRole('button',{name:'Tutup navigasi'});
  await mobileOpen.click();await mobileClose.waitFor({state:'visible'});assert.equal(await toggle.isVisible(),false);assert.equal(await brand.isVisible(),true);
  await mobileClose.click();await rail.waitFor({state:'hidden'});assert.equal(await mobileOpen.evaluate(el=>el===document.activeElement),true);
  await page.setViewportSize({width:1440,height:900});
  // Theme changes through actual Personal controls, then inspect the actual Role headers.
  async function appearance(accent,theme){
    await page.getByRole('tab',{name:'Personal',exact:true}).click();
    assert.ok(await page.locator('[data-slot=card] [data-slot=card-header]').count()>=3);assert.ok(await page.locator('[data-slot=card-content]').count()>=3);assert.equal(await page.getByRole('tab',{name:'Personal',exact:true}).getAttribute('data-slot'),'tabs-trigger');
    await page.getByRole('button',{name:accent==='teal'?'Toska':'Merah',exact:true}).click();
    await page.getByRole('button',{name:theme==='dark'?'Gelap':'Terang',exact:true}).click();
    await page.waitForFunction(({accent,theme})=>document.documentElement.dataset.accent===accent&&document.documentElement.dataset.theme===theme,{accent,theme});
    await page.getByRole('tab',{name:'Pengguna',exact:true}).click();
    await page.getByRole('button',{name:'Role akses',exact:true}).click();
    const actual=await page.locator('.workspace-role-table thead th').first().evaluate(el=>{
      const canvas=document.createElement('canvas');canvas.width=canvas.height=1;const context=canvas.getContext('2d');
      function rgb(color){context.clearRect(0,0,1,1);context.fillStyle=color;context.fillRect(0,0,1,1);return [...context.getImageData(0,0,1,1).data].slice(0,3)}
      function lum(values){return values.map(value=>value/255).map(value=>value<=.04045?value/12.92:((value+.055)/1.055)**2.4).reduce((sum,value,i)=>sum+value*[.2126,.7152,.0722][i],0)}
      const style=getComputedStyle(el),bg=rgb(style.backgroundColor),fg=rgb(style.color),l=[lum(bg),lum(fg)].sort((a,b)=>b-a);
      return {bg,contrast:(l[0]+.05)/(l[1]+.05)};
    });
    assert.ok(actual.contrast>=4.5,'header text must remain readable');
    return actual.bg;
  }
  const tealLight=await appearance('teal','light'),redLight=await appearance('red','light'),tealDark=await appearance('teal','dark'),redDark=await appearance('red','dark');
  assert.deepEqual(tealLight,redLight);assert.deepEqual(tealDark,redDark);assert.notDeepEqual(redLight,redDark);assert.ok(Math.max(...redDark)-Math.min(...redDark)<=4,"dark header neutral");
  // Role table remains open from final Personal accent test.
  const table=page.locator('.workspace-role-table');await table.waitFor({state:'visible'});
  const row=table.getByRole('row').filter({hasText:'QA Role'}),edit=row.getByRole('button',{name:'Ubah role akses QA Role'}),remove=row.getByRole('button',{name:'Hapus role akses QA Role'});
  assert.equal(await edit.getAttribute('title'),'Ubah role akses QA Role');assert.equal(await remove.getAttribute('title'),'Hapus role akses QA Role');
  assert.equal(await table.getByRole('row').filter({hasText:'Super Admin'}).getByRole('button').count(),0);
  assert.equal(await table.getByRole('row').filter({hasText:'Administrator PMO'}).getByRole('button',{name:'Ubah role akses Administrator PMO'}).count(),1);
  assert.equal(await table.getByRole('row').filter({hasText:'Administrator PMO'}).getByRole('button',{name:/Hapus/}).count(),0);
  await edit.focus();await edit.press('Enter');
  const dialog=page.getByRole('dialog',{name:'Atur hak akses grup'});await dialog.waitFor({state:'visible'});
  const projects=dialog.getByRole('row').filter({hasText:'Proyek'});
  const operations=dialog.getByRole('row').filter({hasText:'Operasional'});assert.equal(await operations.getByRole('checkbox').count(),4,'Role Access exposes Log Book delete under Operations');
  assert.equal(await projects.getByRole('checkbox').nth(0).isChecked(),true);assert.equal(await projects.getByRole('checkbox').nth(1).isChecked(),false);assert.equal(await projects.getByRole('checkbox').nth(2).isChecked(),true);assert.equal(await projects.getByRole('checkbox').nth(3).isChecked(),false);
  const allRead=dialog.getByRole('checkbox',{name:'Centang semua Lihat',exact:true}),allCreate=dialog.getByRole('checkbox',{name:'Centang semua Tambah',exact:true}),allUpdate=dialog.getByRole('checkbox',{name:'Centang semua Ubah',exact:true}),allDelete=dialog.getByRole('checkbox',{name:'Centang semua Hapus',exact:true});
  assert.equal(await allRead.count(),1);assert.equal(await allCreate.count(),1);assert.equal(await allUpdate.count(),1);assert.equal(await allDelete.count(),1);
  await allDelete.check();assert.equal(await projects.getByRole('checkbox').nth(3).isChecked(),true);assert.equal(await operations.getByRole('checkbox').nth(3).isChecked(),false,'Bulk delete does not enable a hidden menu');
  await allDelete.uncheck();assert.equal(await projects.getByRole('checkbox').nth(3).isChecked(),false);
  await allRead.check();await allCreate.check();await allUpdate.check();await allDelete.check();assert.equal(await operations.getByRole('checkbox').nth(3).isChecked(),true);
  const alignment=await dialog.locator('.workspace-permission-matrix').evaluate(table=>{const head=[...table.querySelectorAll('thead th input')];const row=[...table.querySelectorAll('tbody tr')].find(r=>r.innerText.includes('Operasional'));const cells=[...row.querySelectorAll('td input')];return head.map((el,i)=>Math.abs((el.getBoundingClientRect().left+el.getBoundingClientRect().width/2)-(cells[i].getBoundingClientRect().left+cells[i].getBoundingClientRect().width/2)))});
  assert.ok(alignment.every(delta=>delta<2),'Header and body checkboxes are centered: '+alignment);
  await allRead.uncheck();assert.equal(await projects.getByRole('checkbox').nth(0).isChecked(),false);assert.equal(await projects.getByRole('checkbox').nth(3).isChecked(),false);assert.equal(await allDelete.isEnabled(),false);
  await dialog.getByRole('button',{name:'Tutup',exact:true}).click();await dialog.waitFor({state:'hidden'});
  const mutations=()=>writes.filter(w=>w.path.includes('/groups/'));
  await remove.click();const confirm=page.getByRole('dialog',{name:'Hapus grup'});await confirm.waitFor({state:'visible'});assert.ok((await confirm.textContent()).includes('QA Role'));assert.equal(mutations().length,0);
  await confirm.getByRole('button',{name:'Batal',exact:true}).click();await confirm.waitFor({state:'hidden'});assert.equal(mutations().length,0);
  await remove.click();await confirm.getByRole('button',{name:'Hapus grup',exact:true}).click();await row.waitFor({state:'hidden'});assert.deepEqual(mutations().map(w=>[w.method,w.path]),[['DELETE','/api/v1/workspace/groups/qa-role']]);
  admin=false;await page.reload();await page.getByRole('heading',{name:'Pengaturan',exact:true}).waitFor();assert.equal(await page.getByRole('tab',{name:'Pengguna',exact:true}).count(),0);
  console.log('PASS global topbar toggle, expanded/collapsed keyboard focus, mobile drawer, Personal accents in light/dark, >=4.5 contrast, role actions and permission protections');
}finally{await browser?.close();await server.close();}
