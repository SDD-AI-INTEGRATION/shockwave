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
  async function adjacent(){
    assert.equal(await toggle.count(),1);assert.equal(await rail.locator('.rail-toggle').count(),0);
    assert.equal(await toggle.locator('xpath=..').getAttribute('class'),'topbar-actions');
    const query=await search.boundingBox(),button=await toggle.boundingBox(),assistant=await page.getByRole('button',{name:'Tanya AI',exact:true}).boundingBox();
    assert.ok(query&&button&&assistant&&button.x+button.width<=query.x+1&&assistant.x>=query.x+query.width-1,'toggle directly precedes search and Tanya AI');
    assert.ok(Math.abs((query.y+query.height/2)-(button.y+button.height/2))<2,'toggle shares global topbar baseline');
    assert.equal(await brand.isVisible(),true);
  }
  await adjacent();assert.equal(await toggle.getAttribute('aria-expanded'),'true');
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
  assert.notDeepEqual(tealLight,redLight);assert.notDeepEqual(tealDark,redDark);assert.notDeepEqual(redLight,redDark);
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
  assert.equal(await projects.getByRole('checkbox').nth(0).isChecked(),true);assert.equal(await projects.getByRole('checkbox').nth(1).isChecked(),false);assert.equal(await projects.getByRole('checkbox').nth(2).isChecked(),true);assert.equal(await projects.getByRole('checkbox').nth(3).isChecked(),false);
  await dialog.getByRole('button',{name:'Tutup',exact:true}).click();await dialog.waitFor({state:'hidden'});
  const mutations=()=>writes.filter(w=>w.path.includes('/groups/'));
  await remove.click();const confirm=page.getByRole('dialog',{name:'Hapus grup'});await confirm.waitFor({state:'visible'});assert.ok((await confirm.textContent()).includes('QA Role'));assert.equal(mutations().length,0);
  await confirm.getByRole('button',{name:'Batal',exact:true}).click();await confirm.waitFor({state:'hidden'});assert.equal(mutations().length,0);
  await remove.click();await confirm.getByRole('button',{name:'Hapus grup',exact:true}).click();await row.waitFor({state:'hidden'});assert.deepEqual(mutations().map(w=>[w.method,w.path]),[['DELETE','/api/v1/workspace/groups/qa-role']]);
  admin=false;await page.reload();await page.getByRole('heading',{name:'Pengaturan',exact:true}).waitFor();assert.equal(await page.getByRole('tab',{name:'Pengguna',exact:true}).count(),0);
  console.log('PASS global topbar toggle, expanded/collapsed keyboard focus, mobile drawer, Personal accents in light/dark, >=4.5 contrast, role actions and permission protections');
}finally{await browser?.close();await server.close();}
