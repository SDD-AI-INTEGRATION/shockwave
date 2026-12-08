// Run after npm run build. Exercise the actual Preview worker with synthetic state.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const { randomUUID, webcrypto }=require('node:crypto');
const { buildSync }=require('esbuild');
const origin='https://shockwave.example.test';
const handlers=new Map();
const {meetings}=JSON.parse(fs.readFileSync('packages/shared/review.json','utf8'));
let failWrite=false;
let snapshot={loggedIn:true,expires:Date.now()+3600000,sessionUser:'reviewer',
  preferences:{theme:'light',accent:'shockwave',collapsed:false},meetings,documents:{}};
const database={
  transaction(){
    const transaction={objectStore:()=>({
      get(){const request={result:structuredClone(snapshot)};queueMicrotask(()=>request.onsuccess());return request},
      put(value){
        if(failWrite){failWrite=false;queueMicrotask(()=>transaction.onerror());return}
        snapshot=structuredClone(value);queueMicrotask(()=>transaction.oncomplete());
      },
    })};
    return transaction;
  },
};
const indexedDB={open(){const request={result:database};queueMicrotask(()=>request.onsuccess());return request}};
vm.runInNewContext(fs.readFileSync('../dist/review-api.js','utf8'),{
  self:{location:new URL(origin),addEventListener:(type,listener)=>handlers.set(type,listener)},
  indexedDB,structuredClone,Response,Request,URL,URLSearchParams,TextEncoder,TextDecoder,crypto:webcrypto,setTimeout,clearTimeout,atob,
  navigator:{language:'id-ID'},
},{displayErrors:false});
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

const shared={exports:{}};
vm.runInNewContext(buildSync({entryPoints:['packages/shared/document-workflow.ts'],bundle:true,write:false,format:'cjs'}).outputFiles[0].text,
  {module:shared,exports:shared.exports,Date,atob});
const {operationWeights,logbookImage,riskDocumentNumber,participantNames}=shared.exports;
(async()=>{
  const unit={kind:'unit',id:'fix-unit',name:'Unit Uji',active:true,code:'UJI',shortName:'',userId:'',unitId:''};
  snapshot.masterEntries=[unit,{kind:'pm',id:'fix-pm',name:'PM Uji',active:true,code:'',shortName:'',userId:'',unitId:unit.id}];
  const [directory]=await api('document-directory');
  const manager=directory.pm.find(pm=>pm.id==='fix-pm');
  assert.deepEqual(manager,{id:'fix-pm',name:'PM Uji',unit:'Unit Uji',title:'Project Manager'});
  assert.ok(directory.authors.every(row=>!('email' in row)));
  const assignment=randomUUID();
  const assigned=await api('documents/assignment/'+assignment,'PUT',{version:0,data:{projectId:'P001',fields:{pmId:'fix-pm',pm:'Salah',projectName:'Salah',pmUnit:'Salah'}}});
  assert.equal(assigned.data.fields.pm,'PM Uji');
  assert.equal(assigned.data.fields.pmTitle,'Project Manager');
  assert.equal(assigned.data.fields.pmUnit,'Unit Uji');
  assert.equal(assigned.data.fields.projectNo,'P001');
  assert.notEqual(assigned.data.fields.projectName,'Salah');
  const riskData={projectId:'P001',fields:{date:'2026-12-07',authorId:'reviewer',author:'Salah',projectName:'Salah'},risks:[]};
  const saveRisk=(id,version,data=riskData)=>api('documents/risk/'+id,'PUT',{version,data});
  const invalidRow={id:'duplicate',description:'Uji',impacts:[],severity:'Sedang',probability:'Sedang',response:''};
  await api('documents/risk/'+randomUUID(),'PUT',{version:0,data:{...riskData,risks:[invalidRow,invalidRow]}},400);
  await api('documents/risk/'+randomUUID(),'PUT',{version:0,data:{...riskData,risks:[{...invalidRow,severity:'invalid'}]}},400);
  const first=await saveRisk(randomUUID(),0);
  assert.equal(first.data.fields.author,'Reviewer Demo');
  assert.equal(first.data.fields.number,'001/PR/PMO-SDD/XII/2026');
  const revised=await saveRisk(first.id,1,{...first.data,fields:{...first.data.fields,date:'2026-12-08',number:'fake'}});
  assert.equal(revised.data.fields.number,first.data.fields.number);
  await api('documents/risk/'+first.id,'DELETE');
  assert.equal((await saveRisk(randomUUID(),0)).data.fields.number,'002/PR/PMO-SDD/XII/2026');
  // Exercise the actual write-failure path, then confirm retry is safe.
  const retryId=randomUUID();
  const beforeFailure=structuredClone(snapshot);
  failWrite=true;
  await api('documents/risk/'+retryId,'PUT',{version:0,data:riskData},500);
  assert.deepEqual(snapshot,beforeFailure);
  const retry=await saveRisk(retryId,0);
  assert.equal(retry.id,retryId);
  assert.equal(riskDocumentNumber('2026-02-30',[]),'');
  assert.equal(riskDocumentNumber('2027-01-01',['005/PR/PMO-SDD/XII/2026']),'001/PR/PMO-SDD/I/2027');
  const weights=(...w)=>({phases:[{items:w.map(w=>({w}))}]});
  for(const invalid of [[60,39.99],[60,40.01],['',100],[101,-1],[]]){
    assert.equal(operationWeights(weights(...invalid)).balanced,false);
    await api('documents/operations/P001','PUT',{version:0,data:weights(...invalid)},400);
  }
  const valid=weights(33.33,33.33,33.34);
  assert.equal(operationWeights(valid).balanced,true);
  await api('documents/operations/P001','PUT',{version:0,data:valid});
  const png='iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB';
  assert.equal(logbookImage(png),'data:image/png;base64,'+png);
  assert.equal(logbookImage(Buffer.from('RIFF0000WEBPdata').toString('base64')).split(';')[0],'data:image/webp');
  assert.equal(logbookImage(Buffer.from('<svg></svg>').toString('base64')),'');
  assert.equal(participantNames('Ayu; Budi\n Citra ').join('/'),'Ayu/Budi/Citra');
  console.log('OK: master PM, unit/jabatan locked by data, risk number permanence, WBS thresholds, raster type, and attendee parsing');
})().catch(e=>{console.error(e);process.exitCode=1});
