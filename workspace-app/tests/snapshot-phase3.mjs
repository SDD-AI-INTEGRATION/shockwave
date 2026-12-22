import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {test} from 'node:test';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {build} from 'esbuild';

const workspace=fileURLToPath(new URL('../',import.meta.url));
const modules=new Map();
function productionModule(name){
  if(!modules.has(name))modules.set(name,(async()=>{
    const result=await build({entryPoints:[join(workspace,'packages/shared',name+'.ts')],bundle:true,write:false,
      platform:'browser',format:'esm',target:'es2022'});
    return import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].contents).toString('base64'));
  })());
  return modules.get(name);
}

async function withWorkbook(run){
  // Keep the bundle below the workspace so the real external ExcelJS package
  // resolves normally. No browser XLSX mock replaces serialization or parsing.
  const directory=await mkdtemp(join(workspace,'.snapshot-phase3-'));
  try{
    const outfile=join(directory,'snapshot-workbook.mjs');
    await build({entryPoints:[join(workspace,'apps/web/src/snapshot-workbook.ts')],bundle:true,
      platform:'node',format:'esm',target:'es2022',external:['exceljs'],outfile});
    const {buildSnapshotWorkbook}=await import(pathToFileURL(outfile).href);
    const {default:ExcelJS}=await import('exceljs');
    await run(buildSnapshotWorkbook,ExcelJS);
  }finally{await rm(directory,{recursive:true,force:true})}
}

function sourceRow(code,name='Project '+code,length=34){
  const values=Array(length).fill(null);
  values[0]=99;values[1]=code;values[2]=name;values[3]='Source alias';values[4]='Source customer';
  values[5]='Source division';values[6]='IT Infrastructure';values[7]='Source subpillar';
  values[8]='2026-01-02';values[9]='2027-12-31';
  values[10]=10.123456;values[11]=1.234567;values[12]=0;values[13]=-0.000001;
  values[24]='Open';values[25]='Y';values[26]='LKP';values[27]='Source sales';values[28]='Source PM';
  values[29]='Source department';values[30]='Merah';values[31]='Source previous week';
  if(length>32)values[32]='Source current week';
  if(length>33)values[33]='Source contract note';
  return {source_row:2,project_code:code,project_id:null,link_state:'unlinked',source_values:values,
    contract_amount:'10123456',actual_amount:'1234567',monthly_amounts:['0','-1',...Array(10).fill(null)],
    paid_through_cutoff:null,pm_unit:{name:'Source unit',code:'SOURCE'}};
}

function operationalProject(id){
  return {id,number:1,latestText:'',priorText:'',verification:false,
    detail:{name:'Current project',customer:'Current customer',pm:'Current PM',sales:'Current sales',
      period:'Untrusted presentation date',value:'999999999',billing:'Monthly contract terms',notes:'Current contract note',resourceCount:3},
    references:{pillarId:'pilar-sumber-daya-ti',pillar:'Managed Services',customerId:'c',pmId:'p',salesId:'s'},
    contractDates:['2027-02-01','2027-11-30'],manualStatus:'Selesai',
    weeklyNotes:{lastWeek:'Current previous\nsecond line',currentWeek:'Current this week'},
    pmUnit:{name:'Current unit',code:'PMO'},pillar:'Software Development',sub:'Current subpillar',status:'Aktif',
    plan:999999999,actual:888888888,planAvailable:true,actualAvailable:true,simulated:false,reported:true,percent:89,end:null};
}

function deepFreeze(value){
  if(value&&typeof value==='object'){
    for(const child of Object.values(value))deepFreeze(child);
    Object.freeze(value);
  }
  return value;
}
const codes=rows=>rows.map(row=>row.project_code);

test('Phase 3: natural text sorting preserves stable ties and puts missing values last in both directions',async()=>{
  const {sortSnapshotRows}=await productionModule('snapshot-table');
  const rows=[sourceRow('ten','Project 10'),sourceRow('two-a','Project 2'),sourceRow('blank',''),
    sourceRow('one','Project 1'),sourceRow('two-b','Project 2'),sourceRow('dash','—')];
  const before=structuredClone(rows);deepFreeze(rows);
  assert.deepEqual(codes(sortSnapshotRows(rows,{id:'name',direction:1})),['one','two-a','two-b','ten','blank','dash']);
  assert.deepEqual(codes(sortSnapshotRows(rows,{id:'name',direction:-1})),['ten','two-a','two-b','one','blank','dash']);
  assert.deepEqual(sortSnapshotRows(rows,{id:'',direction:1}),rows);
  assert.notEqual(sortSnapshotRows(rows,{id:'',direction:1}),rows);
  assert.deepEqual(sortSnapshotRows(rows,{id:'unknown-column',direction:-1}),rows);
  assert.deepEqual(rows,before);
});

test('Phase 3: money ordering and exact disclosure retain large integer and decimal distinctions',async()=>{
  const {sortSnapshotRows,snapshotFullRupiah,snapshotSmallNegative}=await productionModule('snapshot-table');
  const amounts=[['large-high','900719925474099399.12'],['negative-a','-10.20'],['missing',null],
    ['large-low','900719925474099399.11'],['zero','0'],['negative-b','-10.2'],['fraction','0.000001']];
  const rows=amounts.map(([code,value])=>({...sourceRow(code),paid_through_cutoff:value,
    actual_amount:value,monthly_amounts:[value,...Array(11).fill(null)]}));
  const before=structuredClone(rows);deepFreeze(rows);
  for(const id of ['paid','actual','invoice-0']){
    assert.deepEqual(codes(sortSnapshotRows(rows,{id,direction:1})),['negative-a','negative-b','zero','fraction','large-low','large-high','missing']);
    assert.deepEqual(codes(sortSnapshotRows(rows,{id,direction:-1})),['large-high','large-low','fraction','zero','negative-a','negative-b','missing']);
  }
  assert.equal(snapshotFullRupiah(900719925474099399n),'Rp 900.719.925.474.099.399');
  assert.equal(snapshotFullRupiah('900719925474099399.120001'),'Rp 900.719.925.474.099.399,120001');
  assert.equal(snapshotFullRupiah('-0.000001'),'-Rp 0,000001');
  assert.equal(snapshotFullRupiah(-5e-7),'-Rp 0,0000005');
  assert.equal(snapshotFullRupiah('0.00'),'Rp 0');
  assert.equal(snapshotFullRupiah(null),'—');
  assert.equal(snapshotSmallNegative('-4999.999'),true);
  assert.equal(snapshotSmallNegative('-5000'),false);
  assert.equal(snapshotSmallNegative('-0.000001'),true);
  assert.equal(snapshotSmallNegative('-0.00'),false);
  assert.deepEqual(rows,before);
});

test('Phase 3: dates sort as unambiguous calendar values and invalid dates remain last',async()=>{
  const {sortSnapshotRows,snapshotDateKey,snapshotDateLabel}=await productionModule('snapshot-table');
  const values=[['february','2027-02-01'],['ambiguous','01/02/2027'],['january','2027-01-02'],
    ['serial-january',46389],['invalid-leap','2027-02-29'],['empty',null]];
  const rows=values.map(([code,date])=>{const row=sourceRow(code);row.source_values[8]=date;row.source_values[9]=date;return row});
  for(const id of ['start','end']){
    assert.deepEqual(codes(sortSnapshotRows(rows,{id,direction:1})),['january','serial-january','february','ambiguous','invalid-leap','empty']);
    assert.deepEqual(codes(sortSnapshotRows(rows,{id,direction:-1})),['february','january','serial-january','ambiguous','invalid-leap','empty']);
  }
  assert.equal(snapshotDateKey(25569),0);
  assert.equal(snapshotDateKey(59),Date.UTC(1900,1,28));
  assert.equal(snapshotDateKey(60),null);
  assert.equal(snapshotDateKey(61),Date.UTC(1900,2,1));
  assert.equal(snapshotDateKey('2024-02-29'),Date.UTC(2024,1,29));
  for(const value of ['2027-02-29','2027-13-01','01/02/2027',null,Infinity,0])assert.equal(snapshotDateKey(value),null);
  assert.equal(snapshotDateLabel('not a date'),'—');
  for(const value of ['2023-02-10','10/02/2023','10 Feb 2023','10 Februari 2023'])assert.equal(snapshotDateLabel(value,true),'10/02/2023');
  assert.equal(snapshotDateLabel('9 Mei 2023',true),'09/05/2023');
  assert.equal(snapshotDateLabel('29/02/2023',true),'—');
  assert.deepEqual(codes(sortSnapshotRows(rows,{id:'start',direction:1},true)),['january','serial-january','february','ambiguous','invalid-leap','empty']);
});

test('Phase 3: active UUID-linked view uses current authorized metadata without changing source finance',async()=>{
  const {snapshotViewRows}=await productionModule('snapshot-view');
  const row={...sourceRow('000123'),project_id:'authorized-uuid',link_state:'linked'};
  const project=operationalProject('authorized-uuid');
  const before=structuredClone({row,project});deepFreeze(row);deepFreeze(project);
  const [view]=snapshotViewRows([row],[project],true);
  assert.notEqual(view,row);assert.notEqual(view.source_values,row.source_values);
  assert.notEqual(view.monthly_amounts,row.monthly_amounts);
  assert.notEqual(view.pm_unit,project.pmUnit);
  assert.equal(view.source_values.length,34);
  assert.equal(view.source_values[1],'000123');
  assert.equal(view.source_values[2],'Current project');assert.equal(view.source_values[4],'Current customer');
  assert.equal(view.source_values[6],'Managed Services','Use saved references, not the inferred metrics pillar');
  assert.equal(view.source_values[7],'Current subpillar');
  assert.deepEqual(view.source_values.slice(8,10),['2027-02-01','2027-11-30']);
  assert.equal(view.source_values[24],'Close','Use the explicitly stored status');
  assert.deepEqual(view.source_values.slice(27,29),['Current sales','Current PM']);
  assert.deepEqual(view.source_values.slice(31),['Current previous\nsecond line','Current this week','Current contract note']);
  assert.deepEqual(view.pm_unit,{name:'Current unit',code:'PMO'});
  assert.deepEqual(view.source_values.slice(10,24),row.source_values.slice(10,24));
  assert.deepEqual([view.contract_amount,view.actual_amount,view.monthly_amounts,view.paid_through_cutoff],
    [row.contract_amount,row.actual_amount,row.monthly_amounts,row.paid_through_cutoff]);
  for(const index of [3,5,25,26,29,30])assert.equal(view.source_values[index],row.source_values[index]);
  view.source_values[2]='Changed view only';view.monthly_amounts[0]='777';view.pm_unit.code='VIEW';
  assert.deepEqual({row,project},before);
});

test('Phase 3: historical and inaccessible rows retain source values; explicit cleared notes stay empty',async()=>{
  const {snapshotViewRows}=await productionModule('snapshot-view');
  const legacy={...sourceRow('legacy','Source project',32),project_id:'authorized-uuid'};
  legacy.source_values[31]='Legacy current\nsecond line';
  const project=operationalProject('authorized-uuid');
  const expected=[...legacy.source_values.slice(0,31),null,'Legacy current\nsecond line',null];
  const cases=[
    {row:legacy,projects:[project],active:false},
    {row:legacy,projects:[],active:true},
    {row:{...legacy,project_id:'unavailable-uuid'},projects:[project],active:true},
    {row:{...legacy,project_id:null,project_code:project.id,source_values:[...legacy.source_values]},projects:[project],active:true},
  ];
  cases[3].row.source_values[2]=project.detail.name;
  for(const item of cases){
    const before=structuredClone(item);deepFreeze(item);
    const [view]=snapshotViewRows([item.row],item.projects,item.active);
    const values=[...expected];values[2]=item.row.source_values[2];
    assert.deepEqual(view.source_values,values);
    assert.notEqual(view.pm_unit,item.row.pm_unit);
    assert.deepEqual(item,before);
  }
  const cleared={...operationalProject('authorized-uuid'),references:undefined,manualStatus:undefined,contractDates:undefined,
    weeklyNotes:{lastWeek:'',currentWeek:''},pmUnit:undefined};
  cleared.detail={...cleared.detail,notes:''};
  const [view]=snapshotViewRows([legacy],[cleared],true);
  assert.deepEqual(view.source_values.slice(31),[null,null,null]);
  assert.deepEqual(view.source_values.slice(8,10),[null,null],'Cleared operational dates stay empty; source dates or presentation text cannot restore them');
  assert.equal(view.source_values[6],legacy.source_values[6]);
  assert.equal(view.source_values[24],legacy.source_values[24]);
  assert.equal(view.pm_unit,null);
});

test('Phase 3: generated workbook round-trips the entire ordered result with canonical headers and exact values',async()=>{
  const {sortSnapshotRows}=await productionModule('snapshot-table');
  const {projectDataHeaders}=await productionModule('portfolio-snapshot');
  const all=Array.from({length:14},(_,index)=>{
    const code=String(index+1).padStart(6,'0'),row=sourceRow(code,'Project '+(index+1),index===6?32:34);
    row.source_row=100-index;row.source_values[8]='2024-02-29';
    row.paid_through_cutoff='900719925474099399.120001';
    if(index===6)row.source_values[31]='Legacy current\nsecond line';
    return row;
  });
  // Twelve matches exceed the default ten-row page; two deliberately excluded
  // projects must not be accidentally reintroduced by the workbook builder.
  const ordered=sortSnapshotRows(all.filter(row=>!['000001','000014'].includes(row.project_code)),{id:'name',direction:-1});
  const before=structuredClone(ordered);deepFreeze(ordered);
  await withWorkbook(async(buildSnapshotWorkbook,ExcelJS)=>{
    const target={period:{year:2027,month:6},target:{year:2027,amount:120000000,weights:[25,25,25,25]}};
    const generated=await buildSnapshotWorkbook(2027,ordered,6,4,target,true);
    const bytes=await generated.xlsx.writeBuffer();
    const loaded=new ExcelJS.Workbook();await loaded.xlsx.load(bytes);
    const sheet=loaded.getWorksheet('Data proyek');
    assert.ok(sheet);assert.equal(sheet.rowCount,13);assert.equal(sheet.columnCount,34);
    assert.deepEqual(sheet.getRow(1).values.slice(1),projectDataHeaders(2027,true,true));
    assert.deepEqual(Array.from({length:12},(_,index)=>sheet.getRow(index+2).getCell(2).value),codes(ordered));
    assert.deepEqual(Array.from({length:12},(_,index)=>sheet.getRow(index+2).getCell(1).value),Array.from({length:12},(_,index)=>index+1));
    for(let index=0;index<12;index++){
      const row=sheet.getRow(index+2);
      assert.equal(row.getCell(2).type,ExcelJS.ValueType.String);assert.equal(row.getCell(2).numFmt,'@');
      assert.equal(row.getCell(9).type,ExcelJS.ValueType.Date);
      assert.equal(row.getCell(9).value.toISOString(),'2024-02-29T00:00:00.000Z');
      assert.equal(row.getCell(10).value.toISOString(),'2027-12-31T00:00:00.000Z');
      assert.equal(row.getCell(9).numFmt,'yyyy-mm-dd');
      assert.equal(row.getCell(11).value,10.123456);assert.equal(row.getCell(12).value,1.234567);
      assert.equal(row.getCell(13).value,0);assert.equal(row.getCell(14).value,-0.000001);assert.equal(row.getCell(15).value,null);
      for(let column=11;column<=24;column++)assert.equal(row.getCell(column).numFmt,'#,##0.00');
      for(const column of [11,12,13,14])assert.equal(row.getCell(column).type,ExcelJS.ValueType.Number);
      assert.equal(Math.round(row.getCell(12).value*1000000),1234567);
      assert.equal(row.getCell(32).alignment.wrapText,true);assert.equal(row.getCell(33).alignment.wrapText,true);
    }
    const legacy=sheet.getRow(codes(ordered).indexOf('000007')+2);
    assert.deepEqual([legacy.getCell(32).value,legacy.getCell(33).value,legacy.getCell(34).value],[null,'Legacy current\nsecond line',null]);
    const reconciliation=loaded.getWorksheet('Rekonsiliasi');
    assert.equal(reconciliation.rowCount,13);
    assert.equal(reconciliation.getRow(2).getCell(2).value,'1234567');
    assert.equal(reconciliation.getRow(2).getCell(3).value,'900719925474099399.120001');
    assert.equal(reconciliation.getRow(2).getCell(3).type,ExcelJS.ValueType.String);
    assert.match(loaded.getWorksheet('Panduan').getRow(6).getCell(1).value,/Rp 60\.000\.000/);
    assert.deepEqual(ordered,before);
  });
});

test('Phase 3: generated workbook retains invalid date text and formula-like user text as literal strings',async()=>{
  const row=sourceRow('000099','=1+1');
  row.source_values[8]='2027-02-29';row.source_values[9]=null;
  row.source_values[27]='+SUM(1,2)';row.source_values[28]='@SUM(1,2)';
  row.source_values[31]='-1+1';row.source_values[32]='=HYPERLINK("https://example.invalid","label")';
  await withWorkbook(async(buildSnapshotWorkbook,ExcelJS)=>{
    const generated=await buildSnapshotWorkbook(2027,[row],6,1,undefined,false);
    const bytes=await generated.xlsx.writeBuffer();
    const loaded=new ExcelJS.Workbook();await loaded.xlsx.load(bytes);
    const result=loaded.getWorksheet('Data proyek').getRow(2);
    assert.equal(result.getCell(9).value,'2027-02-29');assert.equal(result.getCell(9).type,ExcelJS.ValueType.String);
    assert.equal(result.getCell(10).value,null);
    for(const index of [2,27,28,31,32]){
      const cell=result.getCell(index+1);
      assert.equal(cell.value,row.source_values[index]);
      assert.equal(cell.type,ExcelJS.ValueType.String);
      assert.equal(cell.formula,undefined);
    }
    assert.match(loaded.getWorksheet('Panduan').getRow(2).getCell(1).value,/Revisi historis/);
  });
});
