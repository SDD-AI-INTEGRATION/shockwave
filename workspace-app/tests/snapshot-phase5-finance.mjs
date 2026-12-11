import assert from 'node:assert/strict';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';

const entryPoint=fileURLToPath(new URL('../packages/shared/portfolio-snapshot.ts',import.meta.url));
const productionModule=build({entryPoints:[entryPoint],bundle:true,write:false,
  platform:'browser',format:'esm',target:'es2022'}).then(result=>
  import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].contents).toString('base64')));
const actualRows=(...amounts)=>amounts.map(actual_amount=>({actual_amount}));

test('Phase 5: target achievement rounds to the nearest tenth instead of truncating',async()=>{
  const {snapshotTargetProgress}=await productionModule;
  assert.deepEqual(snapshotTargetProgress(actualRows('60000000'),true,137000000n,70000000n),
    {annual:43.8,period:85.7});
  assert.deepEqual(snapshotTargetProgress(actualRows('5000000'),true,137000000n,30000000n),
    {annual:3.6,period:16.7});
  assert.deepEqual(snapshotTargetProgress(actualRows('0'),true,137000000n,70000000n),
    {annual:0,period:0});
});

test('Phase 5: halfway percentages round away from zero, including signed actuals',async()=>{
  const {snapshotTargetProgress}=await productionModule;
  assert.deepEqual(snapshotTargetProgress(actualRows('1'),true,2000n,4000n),
    {annual:0.1,period:0});
  assert.deepEqual(snapshotTargetProgress(actualRows('-1'),true,2000n,4000n),
    {annual:-0.1,period:-0});
  assert.deepEqual(snapshotTargetProgress(actualRows('-60000000'),true,137000000n,70000000n),
    {annual:-43.8,period:-85.7});
  assert.deepEqual(snapshotTargetProgress(actualRows('100000000','-40000000'),true,137000000n,70000000n),
    {annual:43.8,period:85.7});
});

test('Phase 5: large exact totals preserve values on either side of a rounding boundary',async()=>{
  const {snapshotTargetProgress}=await productionModule;
  const target=10n**40n;
  const halfway=target*877n/2000n; // 43.85%, exactly.
  for(const sign of [1n,-1n]){
    const factor=Number(sign);
    const rows=amount=>actualRows((amount*sign).toString());
    assert.equal(snapshotTargetProgress(rows(halfway-1n),true,target,target).annual,43.8*factor);
    assert.equal(snapshotTargetProgress(rows(halfway),true,target,target).annual,43.9*factor);
    assert.equal(snapshotTargetProgress(rows(halfway+1n),true,target,target).annual,43.9*factor);
    assert.equal(snapshotTargetProgress(actualRows(((halfway-1n)*sign).toString(),sign.toString()),true,target,target).period,43.9*factor);
  }
});

test('Phase 5: incomplete actuals, limited ACL and unavailable targets still hide achievement',async()=>{
  const {snapshotTargetProgress}=await productionModule;
  const hidden={annual:null,period:null};
  assert.deepEqual(snapshotTargetProgress(actualRows('60000000'),false,137000000n,70000000n),hidden);
  assert.deepEqual(snapshotTargetProgress(actualRows('60000000',null),true,137000000n,70000000n),hidden);
  assert.deepEqual(snapshotTargetProgress(actualRows(null),true,137000000n,70000000n),hidden);
  assert.deepEqual(snapshotTargetProgress([],true,137000000n,70000000n),hidden);
  for(const target of [null,0n,-1n]){
    assert.deepEqual(snapshotTargetProgress(actualRows('60000000'),true,target,70000000n),{annual:null,period:85.7});
    assert.deepEqual(snapshotTargetProgress(actualRows('60000000'),true,137000000n,target),{annual:43.8,period:null});
  }
});
