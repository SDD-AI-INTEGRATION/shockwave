import assert from 'node:assert/strict';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
const mod=build({entryPoints:[fileURLToPath(new URL('../packages/shared/snapshot-table.ts',import.meta.url))],bundle:true,write:false,format:'esm',platform:'browser'}).then(r=>import('data:text/javascript;base64,'+Buffer.from(r.outputFiles[0].contents).toString('base64')));
function row(start,status='Open'){
  const source_values=Array(34).fill(null);source_values[8]=start;source_values[24]=status;source_values[30]='Merah';
  return {source_values,contract_amount:null,actual_amount:null};
}
test('Age and Risk use full WIB months, not old workbook conclusion or billing',async()=>{
  const {snapshotProjectAge,snapshotAgeRisk}=await mod;
  const clock=new Date('2026-12-26T17:00:00Z');
  assert.deepEqual(['2026-05-27','2026-06-26','2026-08-27','2026-09-27',null].map(start=>snapshotProjectAge(row(start),clock)),['Merah','Kuning','Kuning','Hijau','Kosong']);
  assert.equal(snapshotProjectAge(row('2020-01-01','Close'),clock),'Hijau');
  assert.equal(snapshotProjectAge(row('2026-05-28'),new Date('2026-12-27T16:59:59Z')),'Kuning');
  assert.equal(snapshotProjectAge(row('2026-05-28'),new Date('2026-12-27T17:00:00Z')),'Merah');
  assert.equal(snapshotAgeRisk(row('2000-01-01')),'Perlu Atensi');
  assert.equal(snapshotAgeRisk(row(null)),'BAU');
  assert.equal(snapshotAgeRisk(row('2000-01-01','Close')),'BAU');
});
