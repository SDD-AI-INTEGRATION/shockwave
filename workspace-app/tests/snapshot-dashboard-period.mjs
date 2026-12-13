import assert from 'node:assert/strict';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';

// Bundle the real chart and helpers, including the browser JSX runtime.
const entryPoint=fileURLToPath(new URL('../apps/web/src/snapshot-period-chart.tsx',import.meta.url));
const productionModule=build({entryPoints:[entryPoint],bundle:true,write:false,
  platform:'browser',format:'esm',target:'es2022',jsx:'automatic'}).then(result=>
  import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].contents).toString('base64')));
const choices=['month','year'];
function row(code,entries={}){
  return {source_row:2,project_code:code,project_id:null,source_values:[],
    contract_amount:null,actual_amount:null,paid_through_cutoff:null,
    monthly_amounts:Array.from({length:12},(_,index)=>entries[index+1]??null)};
}
const values=(module,rows,cutoff)=>choices.map(choice=>module.snapshotPeriodAmount(rows,choice,cutoff));
const members=(module,rows,choice,cutoff)=>rows.filter(value=>module.matchesSnapshotPeriod(value,choice,cutoff)).map(value=>value.project_code);
function buttons(node){
  if(Array.isArray(node))return node.flatMap(buttons);
  if(!node||typeof node!=='object')return [];
  return [...(node.type==='button'?[node]:[]),...buttons(node.props?.children)];
}

test('Dashboard BA uses Jakarta calendar and two ranges',async()=>{
  const module=await productionModule;
  assert.deepEqual(module.snapshotCalendarPeriod(new Date('2026-12-31T16:59:59Z')),{year:2026,month:12});
  assert.deepEqual(module.snapshotCalendarPeriod(new Date('2026-12-31T17:00:00Z')),{year:2027,month:1});
  assert.deepEqual(choices.map(choice=>module.snapshotPeriodLabel(choice,2026,12)),
    ['Bulan ini (Desember)','Sampai dengan Desember 2026']);
  const rows=[row('JANUARY',{1:'100',12:'15'}),row('DECEMBER',{12:'700'}),row('CREDIT',{9:'-50',12:'-25'}),row('UNKNOWN')];
  const original=JSON.stringify(rows);
  assert.deepEqual(values(module,rows,1),[100n,740n]);
  assert.deepEqual(values(module,rows,9),[-50n,740n]);
  assert.deepEqual(values(module,rows,12),[690n,740n]);
  assert.deepEqual(members(module,rows,'month',1),['JANUARY']);
  assert.deepEqual(members(module,rows,'year',1),['JANUARY','DECEMBER','CREDIT']);
  assert.equal(JSON.stringify(rows),original);
});

test('Dashboard BA does not offer an unrelated snapshot year as the current year',async()=>{
  const module=await productionModule;
  const controls=buttons(module.SnapshotPeriodChart({scope:[],year:2027,month:1,hasYear:false,active:'year',choose:()=>{}}));
  assert.deepEqual(controls.map(button=>button.props['aria-label']),
    ['BA · Bulan ini (Januari)','BA · Sampai dengan Desember 2027']);
  assert(controls.every(button=>button.props.disabled&&!button.props['aria-pressed']));
});

test('Dashboard BA preserves unknown, zero and large amounts',async()=>{
  const module=await productionModule;
  const unknown=row('UNKNOWN'),zero=row('ZERO',{1:'0',12:'0'}),credit=row('CREDIT',{1:'-5',12:'-7'});
  assert.deepEqual(values(module,[unknown],12),[null,null]);
  assert.deepEqual(values(module,[zero],12),[0n,0n]);
  assert.deepEqual(values(module,[credit],12),[-7n,-12n]);
  for(const choice of choices){
    assert.equal(module.matchesSnapshotPeriod(unknown,choice,12),false);
    assert.equal(module.matchesSnapshotPeriod(zero,choice,12),false);
    assert.equal(module.matchesSnapshotPeriod(credit,choice,12),true);
  }
  assert.deepEqual(values(module,[row('LARGE',{1:'9007199254740993',12:'1'})],12),[1n,9007199254740994n]);
});
