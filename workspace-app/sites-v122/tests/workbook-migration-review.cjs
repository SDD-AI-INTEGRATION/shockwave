// Run after npm run build. Check that workbook imports are disabled and prior data is still usable.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const { webcrypto }=require('node:crypto');
const origin='https://shockwave.example.test';
const handlers=new Map();
const {meetings}=JSON.parse(fs.readFileSync('packages/shared/review.json','utf8'));
let snapshot={loggedIn:true,expires:Date.now()+3600000,sessionUser:'reviewer',
  preferences:{theme:'light',accent:'shockwave',collapsed:false},meetings,documents:{}};
const database={
  transaction(){
    const transaction={objectStore:()=>({
      get(){const request={result:structuredClone(snapshot)};queueMicrotask(()=>request.onsuccess());return request},
      put(value){
        snapshot=structuredClone(value);queueMicrotask(()=>transaction.oncomplete());
      },
    })};
    return transaction;
  },
};
const indexedDB={open(){const request={result:database};queueMicrotask(()=>request.onsuccess());return request}};
// Mirror WorkerGlobalScope: browser libraries may install timer polyfills on self.
const worker={
  location:new URL(origin),addEventListener:(type,listener)=>handlers.set(type,listener),
  indexedDB,structuredClone,Response,Request,URL,URLSearchParams,TextEncoder,TextDecoder,crypto:webcrypto,
  setTimeout,clearTimeout,setInterval,clearInterval,queueMicrotask,performance,atob,btoa,Blob,File,
  navigator:{language:'id-ID'},
};
worker.self=worker;
process.on('uncaughtException',error=>{
  console.error('Workbook worker uncaught exception:',error.name,error.message);
  console.error(String(error.stack).split('\n').slice(0,8).map(line=>line.slice(0,500)).join('\n'));
  process.exit(1);
});
vm.runInNewContext(fs.readFileSync('../dist/review-api.js','utf8'),worker,{displayErrors:false});
async function api(route,method='GET',body,expected=200){
  const request=new Request(origin+'/api/v1/'+route,{
    method,headers:{'X-Shockwave-Request':'1','Content-Type':'application/json'},
    body:body===undefined?undefined:JSON.stringify(body),
  });
  const response=await new Promise(resolve=>handlers.get('fetch')({request,respondWith:resolve}));
  const result=await response.json();
  assert.equal(response.status,expected,route+': '+(result.message??''));
  return result;
}

(async()=>{
  const seed=JSON.parse(fs.readFileSync('packages/shared/preview-master.json','utf8'));
  const master=await api('workspace/master');
  assert.deepEqual(master.entries.filter(row=>row.kind==='customer'&&row.name!=='Internal SDD').map(row=>row.name).sort(),seed.customer.slice().sort());
  assert.equal(master.entries.filter(row=>row.kind==='pm'&&seed.pm.includes(row.name)).length,9);
  assert.equal(master.entries.filter(row=>row.kind==='sales'&&seed.sales.includes(row.name)).length,15);
  assert.equal((await api('projects/catalog')).customerId.some(row=>row.label==='Koperasi Cahaya Fiktif'),false);
  assert.equal((await api('projects')).find(project=>project.id==='P001').detail.customer,'Koperasi Cahaya Fiktif');
  const projects=await api('projects');
  const original=projects.find(project=>project.id!=='P009');
  assert.ok(original);
  const values=Array(33).fill(null);
  values[1]='FIX-001';values[2]='Proyek impor sebelumnya';
  const imported={...original,id:'P990',number:990,detail:{...original.detail,name:values[2]},
    migrationSource:{row:2,values,issues:['Kode berulang']}};
  const group={id:'00000000-0000-4000-8000-000000000001',name:'PM Impor',edit:false,menus:['projects']};
  const account={id:'00000000-0000-4000-8000-000000000002',name:'PM Fixture',email:'pm-fixture@example.test',
    groupId:group.id,pendingActivation:true,digest:'',preferences:snapshot.preferences};
  snapshot.importedProjects=[imported];
  snapshot.hiddenProjects=[original.id];
  snapshot.groups=[group];
  snapshot.people=[account];
  snapshot.masterEntries=[{kind:'pm',id:'local-pm',name:seed.pm[0],code:'',unitId:'',shortName:'',userId:'',active:false}];
  const merged=await api('workspace/master');
  const matching=merged.entries.filter(row=>row.kind==='pm'&&row.name===seed.pm[0]);
  assert.deepEqual(matching.map(row=>[row.id,row.active]),[['local-pm',false]]);
  assert.equal(merged.people.length,2);
  const before=structuredClone(snapshot);

  assert.equal(handlers.has('message'),false,'workbook worker message channel removed');
  for(const action of ['preview','apply']){
    await api('projects/migration/'+action,'POST',{source:{},signature:'stale',confirmReplace:true},403);
  }
  assert.deepEqual(snapshot,before,'former workbook import cannot change stored data');
  const [result]=await api('projects?q=FIX-001&anomalies=true');
  assert.deepEqual(result.migrationSource,imported.migrationSource);
  assert.ok((await api('workspace')).people.some(person=>person.id===account.id&&person.pendingActivation));
  assert.ok((await api('projects/archive')).some(project=>project.id===original.id));
  await api('projects/'+original.id+'/restore','POST',{});
  assert.ok((await api('projects')).some(project=>project.id===original.id));
  await api('projects/import','POST',{projects:[]},400);
  console.log('PASS: workbook migration unavailable; prior imports, accounts, archive recovery and project import route retained.');
  // The supported project import route remains enabled (unlike the former migration API).
  const rows=Array.from({length:65},(_,i)=>({row:i+2,draft:{name:'Proyek Contoh Regresi '+(i+1),pillarId:'pilar-infrastruktur-jaringan',customerId:'',pmId:'',salesId:'',status:'Aktif',start:'',end:'',value:'',billing:'',notes:'',resourceCount:''}}));
  const imported65=await api('projects/import','POST',{projects:rows},201);
  assert.equal(imported65.count,65);
  const saved65=(await api('projects')).filter(project=>project.detail.name.startsWith('Proyek Contoh Regresi '));
  assert.equal(saved65.length,65);
  const req=new Request(origin+'/api/v1/projects/export.xlsx',{headers:{'X-Shockwave-Request':'1'}});
  const res=await new Promise(resolve=>handlers.get('fetch')({request:req,respondWith:resolve}));
  assert.equal(res.status,200);
  const buffer=Buffer.from(await res.arrayBuffer());
  const zip=await require('jszip').loadAsync(buffer);
  assert.ok(zip.file('xl/workbook.xml'));
  const exported=new (require('exceljs').Workbook)();await exported.xlsx.load(buffer);
  let count=0;exported.getWorksheet('Data proyek').eachRow(row=>{if(String(row.getCell(3).value??'').startsWith('Proyek Contoh Regresi '))count++});
  assert.equal(count,65);
  console.log('PASS: supported project import API persists and exports 65 synthetic projects.');
})().catch(error=>{console.error(error);process.exitCode=1});
