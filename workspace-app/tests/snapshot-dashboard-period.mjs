import assert from 'node:assert/strict';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';

// Bundle the real chart and helpers, including the browser JSX runtime.
const entryPoint=fileURLToPath(new URL('../apps/web/src/snapshot-period-chart.tsx',import.meta.url));
const productionModule=build({entryPoints:[entryPoint],bundle:true,write:false,
  platform:'browser',format:'esm',target:'es2022',jsx:'automatic'}).then(result=>
  import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].contents).toString('base64')));
const choices=['previous','cutoff','month'];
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

test('Dashboard BA: December separates November cumulative, December cumulative and December only',async()=>{
  const module=await productionModule;
  const rows=[
    row('RECORDED',{1:'100000000',11:'200000000',12:'300000000'}),
    row('CREDIT',{11:'-50000000',12:'-25000000'}),
    row('DECEMBER-ONLY',{12:'700000000'}),
    row('OFFSETTING',{1:'5000000',2:'-5000000'}),
    row('ZERO',Object.fromEntries(Array.from({length:12},(_,index)=>[index+1,'0']))),
    row('UNKNOWN'),
  ];
  const original=JSON.stringify(rows);
  assert.deepEqual(choices.map(choice=>module.snapshotPeriodLabel(choice,12)),
    ['Sampai dengan November','Sampai dengan Desember','Desember']);
  assert.deepEqual(values(module,rows,12),[250000000n,1225000000n,975000000n]);
  assert.deepEqual(members(module,rows,'previous',12),['RECORDED','CREDIT','OFFSETTING']);
  assert.deepEqual(members(module,rows,'cutoff',12),['RECORDED','CREDIT','DECEMBER-ONLY','OFFSETTING']);
  assert.deepEqual(members(module,rows,'month',12),['RECORDED','CREDIT','DECEMBER-ONLY']);
  assert.equal(JSON.stringify(rows),original,'Period calculation and drilling must not rewrite source data');
});

test('Dashboard BA: September comparison excludes later invoices from every period',async()=>{
  const module=await productionModule;
  const rows=[
    row('THROUGH-SEPTEMBER',{8:'100000000',9:'200000000',10:'900000000',12:'1000000000'}),
    row('FUTURE-ONLY',{10:'300000000',12:'400000000'}),
  ];
  assert.deepEqual(choices.map(choice=>module.snapshotPeriodLabel(choice,9)),
    ['Sampai dengan Agustus','Sampai dengan September','September']);
  assert.deepEqual(values(module,rows,9),[100000000n,300000000n,200000000n]);
  for(const choice of choices)assert.deepEqual(members(module,rows,choice,9),['THROUGH-SEPTEMBER']);
});

test('Dashboard BA: January has no prior period and never wraps to December',async()=>{
  const module=await productionModule;
  const rows=[row('JANUARY',{1:'500000000',12:'900000000'}),row('DECEMBER',{12:'700000000'})];
  assert.deepEqual(choices.map(choice=>module.snapshotPeriodLabel(choice,1)),
    ['Belum ada periode sebelumnya','Sampai dengan Januari','Januari']);
  assert.deepEqual(values(module,rows,1),[null,500000000n,500000000n]);
  assert.deepEqual(members(module,rows,'previous',1),[]);
  assert.deepEqual(members(module,rows,'cutoff',1),['JANUARY']);
  assert.deepEqual(members(module,rows,'month',1),['JANUARY']);

  const selected=[];
  // Even a stale previous selection cannot make an unavailable period clickable.
  const controls=buttons(module.SnapshotPeriodChart({scope:rows,cutoff:1,active:'previous',choose:choice=>selected.push(choice)}));
  assert.deepEqual(controls.map(button=>button.props['aria-label']),
    ['BA · Belum ada periode sebelumnya','BA · Sampai dengan Januari','BA · Januari']);
  assert.equal(controls[0].props.disabled,true);
  assert.equal(controls[0].props['aria-pressed'],false);
  controls[0].props.onClick();
  assert.deepEqual(selected,[]);
  assert.equal(controls[1].props.disabled,false);
  assert.equal(controls[2].props.disabled,false);
});

test('Dashboard BA: unknown, recorded zero, credits and exact large Rupiah values stay distinct',async()=>{
  const module=await productionModule;
  const unknown=row('UNKNOWN'),zero=row('ZERO',{1:'0',12:'0'}),credit=row('CREDIT',{1:'-5',12:'-7'});
  assert.deepEqual(values(module,[unknown],12),[null,null,null]);
  assert.deepEqual(values(module,[zero],12),[0n,0n,0n]);
  assert.deepEqual(values(module,[credit],12),[-5n,-12n,-7n]);
  for(const choice of choices){
    assert.equal(module.matchesSnapshotPeriod(unknown,choice,12),false);
    assert.equal(module.matchesSnapshotPeriod(zero,choice,12),false);
    assert.equal(module.matchesSnapshotPeriod(credit,choice,12),true);
  }
  assert.deepEqual(values(module,[row('LARGE',{1:'9007199254740993',12:'1'})],12),
    [9007199254740993n,9007199254740994n,1n]);
  assert.deepEqual(values(module,[],12),[null,null,null]);
});
