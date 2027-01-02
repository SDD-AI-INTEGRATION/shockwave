import assert from 'node:assert/strict';
import {test} from 'node:test';
import {applyPortfolioEdit,portfolioEdit,savePortfolioEdit} from '../src/project-portfolio-edits.js';
const base={snapshotId:'11111111-1111-4111-8111-111111111111',version:0,alias:'QA',division:'QA',billingStatus:'Y',documentStatus:'LKP',contract:'1000000',actual:'500000',months:Array.from({length:12},()=>null)};
test('Risk edit stays separate from historical conclusion and retains workbook notes',()=>{
  for(const length of [32,34,35]){
    const values=Array<string|null>(length).fill(null);values[30]='Hijau';values[31]='QA note';if(length>=34){values[32]='QA current';values[33]='QA contract';}
    const row={source_values:values,contract_amount:'1000000',actual_amount:'500000',monthly_amounts:base.months};
    const edit=portfolioEdit.parse({...base,risk:'Perlu Atensi'});
    const updated=applyPortfolioEdit(row,edit);
    assert.equal(updated.source_values[30],'Hijau');assert.equal(updated.source_values[34],'Perlu Atensi');
    assert.equal(updated.source_values[length===32?32:31],'QA note');
    if(length>=34){assert.equal(updated.source_values[32],'QA current');assert.equal(updated.source_values[33],'QA contract');}
    assert.equal(values.length,length);assert.equal(values[34],length===35?null:undefined);
  }
  assert.equal(portfolioEdit.safeParse({...base,risk:'UNKNOWN'}).success,false);
});

test('Stat Proy edit preserves the original row and operational status, validates allowed values',()=>{
  const values=Array<string|null>(35).fill(null);values[24]='Open';values[34]='BAU';
  const row={source_values:values,operational_status:'Open',contract_amount:'1000000',actual_amount:'500000',monthly_amounts:base.months};
  const update=applyPortfolioEdit(row,portfolioEdit.parse({...base,reportStatus:'Close'}));
  assert.equal(update.source_values[24],'Close');assert.equal(update.operational_status,'Open');assert.equal(row.source_values[24],'Open');assert.equal(update.source_values[34],'BAU');
  assert.equal(portfolioEdit.safeParse({...base,reportStatus:'invalid'}).success,false);assert.equal(applyPortfolioEdit(row,portfolioEdit.parse(base)).source_values[24],'Open');
});
test('Report status edit requires an existing linked row in the active snapshot',async()=>{
  const client={query:async(sql:string)=>({rows:sql.includes('portfolio_active_publication')?[{snapshot_id:base.snapshotId}]:[],rowCount:0})} as unknown as import('pg').PoolClient;
  await assert.rejects(savePortfolioEdit(client,'project',portfolioEdit.parse({...base,reportStatus:'Close'})),/tercakup dalam laporan aktif/);
});
