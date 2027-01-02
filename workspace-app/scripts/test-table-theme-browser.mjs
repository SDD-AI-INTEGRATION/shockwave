import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {createServer} from 'vite';
const require=createRequire(import.meta.url);
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const fixture='/@fs/'+resolve('scripts/fixtures/table-theme.tsx').replaceAll('\\','/');
const server=await createServer({mode:'self-hosted',server:{host:'127.0.0.1',port:53172,strictPort:true},plugins:[{name:'table-theme-fixture',configureServer(server){server.middlewares.use('/__table-theme-test',async(req,res)=>{res.setHeader('Content-Type','text/html');res.end(await server.transformIndexHtml('/__table-theme-test','<!doctype html><html><body><div id="root"></div><script type="module" src="'+fixture+'"></script></body></html>'));});}}]});
let browser;
try{
  await server.listen();browser=await chromium.launch({headless:true});const page=await browser.newPage({viewport:{width:1440,height:900}});
  await page.goto('http://127.0.0.1:'+server.httpServer.address().port+'/__table-theme-test');
  await page.locator('#invoice thead th').first().waitFor();await page.locator('#gantt thead th').first().waitFor();
  async function theme(accent,theme){
    const result=await page.evaluate(({accent,theme})=>{
      document.documentElement.dataset.accent=accent;document.documentElement.dataset.theme=theme;
      const canvas=document.createElement('canvas');canvas.width=canvas.height=1;const context=canvas.getContext('2d');
      function rgb(color){context.clearRect(0,0,1,1);context.fillStyle=color;context.fillRect(0,0,1,1);return [...context.getImageData(0,0,1,1).data].slice(0,3)}
      function lum(values){return values.map(value=>value/255).map(value=>value<=.04045?value/12.92:((value+.055)/1.055)**2.4).reduce((sum,value,i)=>sum+value*[.2126,.7152,.0722][i],0)}
      function header(el){const style=getComputedStyle(el),bg=rgb(style.backgroundColor),fg=rgb(style.color),l=[lum(bg),lum(fg)].sort((a,b)=>b-a);return {bg,current:el.classList.contains('gantt-current'),contrast:(l[0]+.05)/(l[1]+.05)}}
      return {interactive:['#regular','#gantt','#invoice'].map(id=>[...document.querySelectorAll(id+' thead th')].map(header)),paper:[...document.querySelectorAll('#paper thead th')].map(el=>getComputedStyle(el).backgroundColor)};
    },{accent,theme});
    for(const table of result.interactive){assert.ok(table.length>0);for(const header of table){if(header.current)assert.notDeepEqual(header.bg,result.interactive[0][0].bg);else assert.deepEqual(header.bg,result.interactive[0][0].bg);assert.ok(header.contrast>=4.5);}}
    return {interactive:result.interactive[0][0].bg,selected:result.interactive[1].find(header=>header.current)?.bg,paper:result.paper};
  }
  const tealLight=await theme('teal','light'),redLight=await theme('red','light'),tealDark=await theme('teal','dark'),redDark=await theme('red','dark');
  assert.deepEqual(tealLight.interactive,redLight.interactive);assert.deepEqual(tealDark.interactive,redDark.interactive);assert.notDeepEqual(tealLight.interactive,tealDark.interactive);assert.ok(Math.max(...tealDark.interactive)-Math.min(...tealDark.interactive)<=4,"dark header neutral");
  assert.ok(tealLight.selected&&redLight.selected&&tealDark.selected&&redDark.selected);assert.notDeepEqual(tealLight.selected,redLight.selected);assert.notDeepEqual(tealDark.selected,redDark.selected);
  assert.deepEqual(tealLight.paper,redLight.paper);assert.deepEqual(tealDark.paper,redDark.paper);assert.deepEqual(tealLight.paper,tealDark.paper);
  console.log('PASS actual DataTable, WeeklyGantt and MonthlyInvoice use neutral headers with accent on current period and readable contrast; document preview headers unchanged');
}finally{await browser?.close();await server.close();}
