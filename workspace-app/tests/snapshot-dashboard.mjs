import assert from 'node:assert/strict';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';

const modules=new Map();
function productionModule(name){
  if(!modules.has(name))modules.set(name,(async()=>{
    const entryPoint=fileURLToPath(new URL('../packages/shared/'+name+'.ts',import.meta.url));
    const result=await build({entryPoints:[entryPoint],bundle:true,write:false,platform:'browser',format:'esm',target:'es2022'});
    return import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].contents).toString('base64'));
  })());
  return modules.get(name);
}

function reportRow(source_row,project_id,contract='100000000',actual='60000000'){
  const source_values=Array(34).fill(null);
  source_values[0]=source_row-1;source_values[1]='CODE-'+source_row;source_values[2]='Source project '+source_row;
  source_values[4]='Source customer';source_values[6]='IT Infrastructure';source_values[7]='Source subpillar';
  source_values[10]=contract===null?null:Number(contract)/1000000;
  source_values[11]=actual===null?null:Number(actual)/1000000;
  source_values[23]=20;source_values[24]='Open';source_values[25]='Y';source_values[26]='LKP';
  source_values[29]='Source unit';source_values[30]='Merah';source_values[31]='Source previous';source_values[32]='Source current';
  return {source_row,project_code:source_values[1],project_id,link_state:project_id?'linked':'unlinked',source_values,
    contract_amount:contract,actual_amount:actual,monthly_amounts:[...Array(11).fill(null),'20000000'],paid_through_cutoff:'123'};
}

function project(id,name='Current '+id){
  return {id,number:1,latestText:'Not a financial source',priorText:'',verification:false,entrySource:'manual',
    detail:{name,customer:'Current customer',pm:'Current PM',sales:'Current sales',period:'Untrusted presentation date',
      value:999999999,billing:'Monthly contract terms',notes:'Current contract note',resourceCount:3},
    references:{pillarId:'pilar-sumber-daya-ti',pillar:'Managed Services',customerId:'c',pmId:'p',salesId:'s'},
    contractDates:['2027-02-01','2027-11-30'],manualStatus:'Selesai',
    weeklyNotes:{lastWeek:'Current previous',currentWeek:'Current this week'},pmUnit:{name:'Current unit',code:'PMO'},
    pillar:'Software Development',sub:'Current subpillar',status:'Aktif',plan:999999999,actual:888888888,
    planAvailable:true,actualAvailable:true,simulated:false,reported:true,percent:89,end:null};
}

function freeze(value){
  if(value&&typeof value==='object'){
    for(const child of Object.values(value))freeze(child);
    Object.freeze(value);
  }
  return value;
}

test('F1: active table appends authorized current UUIDs once and preserves all original report rows',async()=>{
  const {dashboardViewRows,dashboardReportRows,dashboardRowKey,isNativeDashboardRow}=await productionModule('snapshot-dashboard');
  const source=[reportRow(2,'linked-uuid'),reportRow(3,null),{...reportRow(4,null),link_state:'unavailable'}];
  const native=project('native-uuid'),linked=project('linked-uuid');
  const current=[linked,native,{...native,detail:{...native.detail,name:'Duplicate UUID'}}];
  const before=structuredClone({source,current});freeze(source);freeze(current);
  const rows=dashboardViewRows(source,current,true);
  assert.equal(rows.length,4);
  assert.deepEqual(rows.map(dashboardRowKey),['report:2','report:3','report:4','project:native-uuid']);
  assert.deepEqual(dashboardReportRows(rows).map(row=>row.source_row),[2,3,4]);
  assert.deepEqual(rows.filter(isNativeDashboardRow).map(row=>row.project_id),['native-uuid']);
  assert.equal(rows[0].source_values[2],linked.detail.name);
  assert.equal(rows[0].source_values[24],'Open','Published Stat Proy remains independent of operations');
  assert.equal(rows[0].operational_status,'Closed');
  assert.equal(rows[1].operational_status,null,'No inferred status on unlinked workbook rows');
  assert.equal(rows[3].operational_status,'Closed');
  assert.equal(rows[1].project_id,null);assert.equal(rows[1].source_values[2],source[1].source_values[2]);
  assert.equal(rows[2].link_state,'unavailable');
  assert.deepEqual({source,current},before);
});

test('F1: native rows contain current metadata but no invented annual finance or workbook categories',async()=>{
  const [{dashboardViewRows,isNativeDashboardRow},{snapshotOperationalCategory}]=await Promise.all([
    productionModule('snapshot-dashboard'),productionModule('portfolio-snapshot'),
  ]);
  const native=freeze(project('native-uuid'));
  const [row]=dashboardViewRows([], [native],true);
  assert.equal(isNativeDashboardRow(row),true);assert.equal(row.source_row,-1);
  assert.equal(row.project_code,native.id,'Use the known UUID without inventing a business code');
  assert.equal(row.source_values[2],native.detail.name);assert.equal(row.source_values[4],native.detail.customer);
  assert.equal(row.source_values[6],'Managed Services');assert.equal(row.source_values[7],native.sub);
  assert.deepEqual(row.source_values.slice(8,10),native.contractDates);
  assert.equal(row.source_values[24],'Close');
  assert.deepEqual(row.source_values.slice(27,29),[native.detail.sales,native.detail.pm]);
  assert.deepEqual(row.source_values.slice(31),[native.weeklyNotes.lastWeek,native.weeklyNotes.currentWeek,native.detail.notes]);
  assert.deepEqual(row.source_values.slice(10,24),Array(14).fill(null));
  for(const index of [0,3,5,25,26,29,30])assert.equal(row.source_values[index],null);
  assert.equal(snapshotOperationalCategory('status',row.source_values[24]),'Selesai');
  assert.equal(snapshotOperationalCategory('billing',row.source_values[25]),'Belum tersedia');
  assert.equal(snapshotOperationalCategory('docs',row.source_values[26]),'Belum tersedia');
  assert.deepEqual([row.contract_amount,row.actual_amount,row.paid_through_cutoff],[null,null,null]);
  assert.deepEqual(row.monthly_amounts,Array(12).fill(null));
  assert.notEqual(row.pm_unit,native.pmUnit);assert.deepEqual(row.pm_unit,native.pmUnit);
  row.pm_unit.code='VIEW-ONLY';
  assert.equal(native.pmUnit.code,'PMO');
});

test('F1: corporate report totals and achievement do not change when native projects join the table',async()=>{
  const [{dashboardViewRows,dashboardReportRows},{snapshotTotal,snapshotOutstanding,snapshotTargetProgress}]=await Promise.all([
    productionModule('snapshot-dashboard'),productionModule('portfolio-snapshot'),
  ]);
  const source=[reportRow(2,'linked-one'),reportRow(3,'linked-two','20000000','0')];
  const rows=dashboardViewRows(source,[project('linked-one'),project('linked-two'),project('native')],true);
  const members=dashboardReportRows(rows);
  assert.equal(rows.length,3);assert.equal(members.length,2);
  assert.equal(snapshotTotal(members,'contract_amount'),120000000n);
  assert.equal(snapshotTotal(members,'actual_amount'),60000000n);
  assert.equal(snapshotOutstanding(members),60000000n);
  assert.deepEqual(snapshotTargetProgress(members,true,137000000n,137000000n),{annual:43.8,period:43.8});
  assert.deepEqual(snapshotTargetProgress(members,false,137000000n,137000000n),{annual:null,period:null});
  const missing=dashboardReportRows(dashboardViewRows([reportRow(2,'linked-one','100000000',null)], [project('native')],true));
  assert.deepEqual(snapshotTargetProgress(missing,true,137000000n,137000000n),{annual:null,period:null},'A missing report actual still suppresses achievement');
  assert.deepEqual(dashboardReportRows(rows.filter(row=>row.project_id==='native')),[],'Selecting only native projects cannot create a financial report cohort');
});

test('F1: history keeps membership and source values; broad metadata cannot add removed projects',async()=>{
  const {dashboardViewRows,dashboardReportRows}=await productionModule('snapshot-dashboard');
  const source=freeze([reportRow(2,'historical-uuid'),reportRow(3,null)]);
  const current=[project('native-uuid')],allAuthorized=[...current,project('historical-uuid'),project('removed-uuid')];
  const history=dashboardViewRows(source,current,false,allAuthorized);
  assert.equal(history.length,source.length);
  assert.equal(history[0].operational_status,null,'Historical report does not invent a past operational status');
  for(let i=0;i<source.length;i++){
    assert.deepEqual(history[i].source_values,source[i].source_values);
    assert.deepEqual(history[i].monthly_amounts,source[i].monthly_amounts);
    assert.notEqual(history[i].source_values,source[i].source_values);
  }
  const active=dashboardViewRows(source,current,true,allAuthorized);
  assert.equal(active.length,3);
  assert.equal(active[0].source_values[2],'Current historical-uuid');
  assert.equal(active.some(row=>row.project_id==='removed-uuid'),false);
  assert.equal(dashboardReportRows(active).length,2);
});

test('F1: matching names or workbook codes never link native projects or grant metadata access',async()=>{
  const {dashboardViewRows}=await productionModule('snapshot-dashboard');
  const source=reportRow(2,null);source.project_code='native-uuid';source.source_values[1]='native-uuid';
  const native=project('native-uuid',source.source_values[2]);
  const rows=dashboardViewRows([source],[native],true);
  assert.equal(rows.length,2);assert.equal(rows[0].project_id,null);
  assert.deepEqual(rows[0].source_values,source.source_values);
  assert.equal(rows[1].project_id,native.id);
  const inaccessible=reportRow(3,'not-in-authorized-catalogue');
  const [view]=dashboardViewRows([inaccessible],[],true,[native]);
  assert.deepEqual(view.source_values,inaccessible.source_values);
});

test('F1: report boundary rejects native, untagged synthetic and unknown-provenance rows',async()=>{
  const {dashboardViewRows,dashboardReportRows,assertReportRows}=await productionModule('snapshot-dashboard');
  const source=reportRow(2,'linked-uuid');
  const rows=dashboardViewRows([source],[project('native-uuid')],true);
  assert.doesNotThrow(()=>assertReportRows([source]));
  assert.doesNotThrow(()=>assertReportRows(dashboardReportRows(rows)));
  assert.throws(()=>assertReportRows(rows),/hanya dapat memuat baris dari laporan/);
  const {view_origin,row_key,...untagged}=rows[1];
  assert.throws(()=>assertReportRows([untagged]),/hanya dapat memuat baris dari laporan/);
  assert.throws(()=>assertReportRows([{...source,view_origin:'unknown'}]),/hanya dapat memuat baris dari laporan/);
  assert.throws(()=>dashboardViewRows(rows,[],false),/hanya dapat memuat baris dari laporan/);
});

test('P1: cohort reconciliation preserves unlinked workbook rows and native project identity',async()=>{
  const {dashboardViewRows,dashboardCohortCounts}=await productionModule('snapshot-dashboard');
  const source=[reportRow(2,'linked-one'),reportRow(3,null),reportRow(4,'linked-two')];
  const current=[project('linked-one'),project('native-a'),project('native-b')];
  const active=dashboardViewRows(source,current,true);
  assert.deepEqual(dashboardCohortCounts(active),{
    total:5,workbook:3,linkedWorkbook:2,unlinkedWorkbook:1,currentOnly:2,
  });
  assert.deepEqual(dashboardCohortCounts(dashboardViewRows(source,current,false)),{
    total:3,workbook:3,linkedWorkbook:2,unlinkedWorkbook:1,currentOnly:0,
  });
  assert.equal(active.filter(row=>row.project_id==='linked-one').length,1,'linked project is not duplicated');
});

test('P0: suspect target detection never silently rescales the stored Rupiah value',async()=>{
  const {targetAmountRequiresReview,cumulativeTarget}=await productionModule('corporate-target');
  const saved={year:2026,amount:190000,weights:[15,25,30,30]};
  const actual=151861870000n;
  assert.equal(targetAmountRequiresReview(actual,BigInt(saved.amount)),true);
  assert.equal(cumulativeTarget(saved,12),190000,'stored target stays in full Rupiah');
  assert.equal(targetAmountRequiresReview(actual,190000000000n),false,'correct target does not warn');
  assert.equal(targetAmountRequiresReview(null,190000n),false,'unknown actual cannot imply mismatch');
  assert.equal(targetAmountRequiresReview(actual,null),false,'unknown target cannot imply mismatch');
  assert.equal(targetAmountRequiresReview(190000000n,190000n),false,'threshold is strictly above 1000 times');
});

test('F7: owner Department maps SLS to SLG and PM choices match each selected Department',async()=>{
  const {snapshotOwnerLabel,snapshotPmCandidates}=await productionModule('portfolio-snapshot');
  const a=reportRow(2,'pmo');a.source_values[29]=' pmo ';a.source_values[5]=' Engineering ';
  const b=reportRow(3,'opr');b.source_values[29]='OPR';b.source_values[5]='operations';
  const c=reportRow(4,'sls');c.source_values[29]='sls';c.source_values[5]=' SALES ';
  const mismatch=reportRow(5,'mismatch');mismatch.source_values[29]='OPR';
  const unmapped=reportRow(6,'unmapped');unmapped.source_values[29]='PMO';
  a.pm_unit={code:'pmo',name:'Project Management Office'};
  b.pm_unit={code:'OPR',name:'Operasional'};
  c.pm_unit={code:'SLG',name:'Sales'};
  mismatch.pm_unit=a.pm_unit;
  assert.equal(snapshotOwnerLabel(a.source_values[29]),'PMO');
  assert.equal(snapshotOwnerLabel('opr'),'OPR');
  assert.equal(snapshotOwnerLabel(' SlS '),'SLG');
  assert.equal(snapshotOwnerLabel('Other Unit'),'Other Unit');
  const rows=[a,b,c,mismatch,unmapped];
  assert.deepEqual(snapshotPmCandidates(rows,[],['PMO']).map(row=>row.project_id),['pmo']);
  assert.deepEqual(snapshotPmCandidates(rows,[],['OPR','PMO']).map(row=>row.project_id),['pmo','opr']);
  assert.deepEqual(snapshotPmCandidates(rows,[],['SLG']).map(row=>row.project_id),['sls']);
  assert.deepEqual(snapshotPmCandidates(rows,['Operasional'],[]).map(row=>row.project_id),['opr']);
  assert.equal(a.source_values[29],' pmo ','source remains unchanged');
});

test('F8: non-finance metadata filter is OR within fields and AND across authorized fields',async()=>{
  const {matchesProjectMetadata,projectMetadataOptions,projectMetadataValue}=await productionModule('project-metadata-filters');
  const first=project('alpha','Alpha'),second=project('beta','Beta');
  first.detail.pm='Team A';first.detail.sales='Sales A';first.pmUnit={name:'Finance',code:'PMO'};
  second.detail.pm='Team B';second.detail.sales='Sales B';second.pmUnit={name:'Operations',code:'OPR'};
  assert.deepEqual(projectMetadataOptions([first,second],'pm'),['Team A','Team B']);
  assert.equal(projectMetadataValue(first,'division'),'Finance');
  assert.equal(matchesProjectMetadata(first,{pm:[' team a '],owner:['pmo']}),true);
  assert.equal(matchesProjectMetadata(second,{pm:[' team a ','team b'],owner:['PMO']}),false);
  assert.equal(matchesProjectMetadata(second,{pm:['team a','team b'],owner:[' opr ']}),true);
  assert.equal(matchesProjectMetadata(first,{pm:['Team B']}),false);
});
