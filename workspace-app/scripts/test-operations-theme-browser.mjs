import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {readFile} from 'node:fs/promises';
import {createServer} from 'vite';
import {unzipSync,strFromU8} from 'fflate';
const require=createRequire(import.meta.url);
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const fixture='/@fs/'+resolve('scripts/fixtures/operations-wrapper.tsx').replaceAll('\\','/');
const server=await createServer({mode:'self-hosted',cacheDir:'node_modules/.vite-operations-theme',server:{host:'127.0.0.1',port:5181,strictPort:true,hmr:false,watch:null},plugins:[{name:'operations-theme-fixture',configureServer(server){server.middlewares.use('/__operations-theme-test',async(req,res)=>{res.setHeader('Content-Type','text/html');res.end(await server.transformIndexHtml('/__operations-theme-test','<!doctype html><html><body><div id="root"></div><script type="module" src="'+fixture+'"></script></body></html>'));});}}]});
function plan(id){return {id,version:1,updated:'2027-01-10T00:00:00Z',data:{version:2,project:{name:'Synthetic '+id,start:'2027-01-01',end:'2027-01-29',status:id==='P1'?'2027-01-22':'2027-01-15'},phases:[{uid:'qa-phase',name:'QA phase',color:'#266FF1',items:[{uid:'qa-done',name:'QA completed work',w:50,s:0,d:2,v:[50,100],m:'rata',actual:{0:50,1:100}},{uid:'qa-next',name:'QA next planned work',w:50,s:1,d:3,v:[20,60,100],m:'rata',actual:{1:10,2:25}}]}],report:{kendala:[],weeks:{}}}};}
const note={id:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',date:'2027-01-15',activity:'Synthetic weekly log entry',owner:'QA Owner',result:'QA known result',type:'Aktivitas'};
let browser;
try {
 await server.listen();const origin='http://127.0.0.1:'+server.httpServer.address().port;
 browser=await chromium.launch({headless:true});
 const page=await browser.newPage({viewport:{width:1440,height:900}});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/api/**',r=>{const path=new URL(r.request().url()).pathname;assert.equal(r.request().method(),'GET');if(path.endsWith('/documents/operations'))return r.fulfill({json:[plan('P1'),plan('P2')]});if(path.includes('/documents/logbook/logbook-'))return r.fulfill({json:{id:path.split('/').at(-1),version:1,data:{projectId:'P1',week:3,entries:[note]}}});return r.fulfill({json:[]});});
 await page.goto(origin+'/__operations-theme-test?writable=1');
 await page.locator('#ops-project').click();await page.getByRole('option',{name:/Synthetic project Alpha/}).click();
 await page.getByRole('tab',{name:'Laporan Mingguan',exact:true}).click();
 const iframe=page.frameLocator('iframe[title="Editor operasional"]');
 const scenarios=[['light','violet'],['light','teal'],['dark','violet'],['dark','teal']];
 async function verify(selector,kind){
  await iframe.locator(selector).first().waitFor();
  const colors=[];
  for(const [theme,accent] of scenarios){
   await page.evaluate(([theme,accent])=>Object.assign(document.documentElement.dataset,{theme,accent}),[theme,accent]);
   await page.waitForFunction(([t,a])=>{const root=document.querySelector('iframe[title="Editor operasional"]')?.contentDocument?.documentElement;return root?.dataset.theme===t&&root?.dataset.accent===a},[theme,accent]);
   const reference=await page.evaluate(()=>{const el=document.createElement('span');el.style.background='color-mix(in srgb,var(--panel) 78%,var(--focus) 22%)';el.style.color='var(--ink)';document.body.appendChild(el);const css=getComputedStyle(el),bg=css.backgroundColor,fg=css.color;el.remove();return {bg,fg};});
   const actual=await iframe.locator(selector).evaluateAll(nodes=>nodes.map(el=>{const css=getComputedStyle(el),bg=css.backgroundColor,fg=css.color;const c=document.createElement('canvas').getContext('2d');const pixel=v=>{c.clearRect(0,0,1,1);c.fillStyle=v;c.fillRect(0,0,1,1);return Array.from(c.getImageData(0,0,1,1).data).slice(0,3)};const lum=rgb=>rgb.map(v=>v/255).map(v=>v<=0.04045?v/12.92:((v+0.055)/1.055)**2.4).reduce((n,v,i)=>n+[0.2126,0.7152,0.0722][i]*v,0);const a=lum(pixel(bg)),b=lum(pixel(fg));return {bg,fg,contrast:(Math.max(a,b)+.05)/(Math.min(a,b)+.05)};}));
   for(const cell of actual){assert.equal(cell.bg,reference.bg);assert.equal(cell.fg,reference.fg);assert.ok(cell.contrast>=4.5,kind+' insufficient contrast '+JSON.stringify(cell));}
   colors.push(reference.bg);console.log(kind,theme,accent,reference.bg,'contrast',actual[0].contrast.toFixed(2));
  }
  assert.equal(new Set(colors).size,4,kind+' must update on both theme and accent changes');
 }
 await verify('.rp-tbl thead th','Native report');
 await page.getByRole('tab',{name:'Linimasa',exact:true}).click();
 await verify('.timeline-grid-header,.timeline-month-header,.timeline-sticky-header,.timeline-week-header','Native timeline');
 assert.equal(await iframe.locator('.timeline-week-header[data-current="true"]').count(),1);
 assert.deepEqual(errors,[]);
}finally{await browser?.close();await server.close();}
