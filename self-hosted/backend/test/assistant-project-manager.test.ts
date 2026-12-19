import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Pool} from 'pg';
import {
  requestedProjectManager,selectProjectsByManager,summarizeProjectsByManager,
  summarizePublishedManagerRows,needsManagerClarification,
  type AssistantManagerProject,type PublishedManagerRow,
} from '../src/assistant-project-manager.js';

const row=(i:number,pm_name:string|null):AssistantManagerProject=>({
  id:`00000000-0000-0000-0000-${String(i).padStart(12,'0')}`,
  code:`C001-${String(i).padStart(9,'0')}`,
  name:`Proyek uji ${i}`,status:i%2?'active':'completed',pm_name,
});

test('PM intent reads full name or initials but does not steal generic project questions',()=>{
  for(const q of [
    'ada berapa proyek yang project manager nya Dian R. P',
    'Berapa jumlah proyek PM Dian R.P?',
    'Daftar proyek manajer proyek Dian Rosa Pratama',
  ])assert.match(requestedProjectManager(q)||'',/Dian/);
  assert.equal(requestedProjectManager('Berapa jumlah seluruh proyek aktif?'),null);
  assert.equal(requestedProjectManager('Project manager Dian R. P'),null);
});

test('CodeQL regression: whitespace-heavy PM prompts parse without backtracking',()=>{
  // Valid endpoint questions are capped at 2,000 characters. Each pair of
  // whitespace runs below stays inside that limit; tripling one run exceeds it.
  const spaces=' '.repeat(700);
  const tabs='\t'.repeat(700);
  assert.equal(requestedProjectManager('ada berapa proyek pm'+spaces+'nya'+spaces+'Dian R. P'),'Dian R. P');
  assert.equal(requestedProjectManager('ada berapa proyek pm'+tabs+'nya'+tabs+'Dian R. P'),'Dian R. P');
  assert.equal(requestedProjectManager('ada berapa proyek pm'+spaces+'Dian R. P'), 'Dian R. P');
  assert.equal(requestedProjectManager('ada berapa proyek pm'+spaces+'Dian R. P sekarang'),'Dian R. P');
  assert.equal(requestedProjectManager('ada berapa proyek pm'+spaces+'Dian R. P.'),'Dian R. P');
  assert.equal(requestedProjectManager('ada berapa proyek pm'+spaces.repeat(3)+'Dian R. P'),null);
  assert.equal(requestedProjectManager('ada berapa proyek pm'+' '.repeat(250_000)+'Dian R. P'),null);
});
test('PM match includes one unambiguous full-name expansion without merging different managers',()=>{
  const projects=[row(1,'Dian R.P'),row(2,'Dian Rosa Pratama'),row(3,'Sandi Rosa Pratama')];
  assert.deepEqual(selectProjectsByManager(projects,'Dian R. P').rows.map(x=>x.code),
    [projects[0].code,projects[1].code]);
  const ambiguous=selectProjectsByManager([...projects,row(4,'Dian Ratna Putri')],'Dian R.P');
  assert.equal(ambiguous.rows.length,0);
  assert.equal(ambiguous.ambiguous.length,2);
});

test('PM project count is computed from all authorized DB rows, not sampled 16 nor fixed to 16',async()=>{
  const allowed=Array.from({length:217},(_,i)=>row(i+1,i<16?'Dian Rosa Pratama':'PM Lain'));
  let called=0;
  const db={query:async(sql:string,values:unknown[])=>{
    called++;
    assert.match(sql,/p\.id=ANY\(\$1::uuid\[\]\)/);
    assert.match(sql,/master_pm_id/);
    assert.doesNotMatch(sql,/portfolio_active_publication/);
    assert.doesNotMatch(sql,/portfolio_snapshot_rows/);
    assert.match(sql,/p\.archived_at IS NULL/);
    assert.deepEqual(values,[allowed.map(x=>x.id)]);
    return {rows:allowed};
  }} as unknown as Pool;
  const result=await summarizeProjectsByManager(db,allowed.map(x=>x.id),'Dian R. P');
  assert.equal(called,1);
  assert.equal(result.total,16);
  assert.equal(result.sources.length,16);
  assert.match(result.answer,/Ada 16 proyek/);
  assert.doesNotMatch(result.answer,/16 dari 217 proyek yang diizinkan/);

  const small=selectProjectsByManager(allowed.slice(0,2),'Dian R. P');
  assert.equal(small.rows.length,2);
});

test('relative PM questions request clarification instead of falling through to GPT sample',()=>{
  assert.equal(needsManagerClarification('Berapa proyek yang dikelola PM lain?'),true);
  assert.equal(needsManagerClarification('Berapa jumlah proyek project manager lainnya?'),true);
  assert.equal(needsManagerClarification('Berapa proyek PM Dian R. P?'),false);
  assert.equal(needsManagerClarification('Berapa jumlah seluruh proyek aktif?'),false);
});
test('Superadmin reconciliation separates 16 published PM rows from 15 linked operational projects',async()=>{
  const operational=Array.from({length:15},(_,i)=>row(i+1,'Dian R.P'));
  const snapshot:PublishedManagerRow[]=[
    ...operational.map(p=>({
      project_code:p.code,name:p.name,status:p.status,pm_name:'Dian R.P',source_pm_name:'Dian R.P',project_id:p.id,
      link_state:'linked' as const,
    })),
    {project_code:'C001-999999999',name:'Proyek belum tersinkronisasi',status:'Active',
      pm_name:'Dian R.P',source_pm_name:'Dian R.P',project_id:null,link_state:'unlinked'},
    {project_code:'C999-999999998',name:'Di luar scope',status:'Active',
      pm_name:'Dian R.P',project_id:'00000000-0000-0000-0000-888888888888',link_state:'out_of_scope'},
  ];
  const summary=summarizePublishedManagerRows(snapshot,'Dian Rosa Pratama');
  assert.equal(summary.total,16);
  assert.equal(summary.linked,15);
  assert.equal(summary.unlinked,1);
  assert.equal(summary.rows.some(r=>r.project_code==='C999-999999998'),false);
  let queries=0;
  const db={query:async(sql:string,values:unknown[])=>{
    queries++;
    assert.deepEqual(values,[operational.map(p=>p.id)]);
    if(queries===1){
      // Canonical operational PM count must not inherit stale workbook labels.
      assert.match(sql,/master_pm_id/);
      assert.match(sql,/p\.id=ANY\(\$1::uuid\[\]\)/);
      assert.doesNotMatch(sql,/portfolio_active_publication/);
    }else{
      // The second query reconciles linked and unlinked published workbook rows.
      assert.match(sql,/portfolio_active_publication/);
      assert.match(sql,/native AS/);
      assert.match(sql,/source_values->>28 AS source_pm_name/);
    }
    return {rows:queries===1?operational:snapshot};
  }} as unknown as Pool;
  const result=await summarizeProjectsByManager(db,operational.map(p=>p.id),'Dian R. P',true);
  assert.equal(queries,2);
  assert.equal(result.total,16);
  assert.equal(result.sources.length,15);
  assert.match(result.answer,/16 proyek\/baris/);
  assert.match(result.answer,/15 terhubung/);
  assert.match(result.answer,/C001-999999999/);
  assert.match(result.answer,/BELUM TERHUBUNG/);
  assert.match(result.answer,/proyek operasional.*15/);
});
test('staff PM queries never include unlinked publication rows',async()=>{
  const projects=[row(1,'Dian R.P')];
  let queries=0;
  const db={query:async()=>{queries++;return {rows:projects};}} as unknown as Pool;
  const result=await summarizeProjectsByManager(db,[projects[0].id],'Dian R. P');
  assert.equal(queries,1);
  assert.equal(result.total,1);
  assert.deepEqual(result.sources,[projects[0].code]);
});
test('snapshot reconciliation cannot merge distinct full PM names with identical initials',()=>{
  const rows:PublishedManagerRow[]=[
    {project_code:'A',name:'a',status:'Active',pm_name:'Dian Rosa Pratama',project_id:null,link_state:'unlinked'},
    {project_code:'B',name:'b',status:'Active',pm_name:'Dian Ratna Putri',project_id:null,link_state:'unlinked'},
  ];
  const summary=summarizePublishedManagerRows(rows,'Dian R.P');
  assert.equal(summary.total,0);
  assert.equal(summary.ambiguous.length,2);
});

test('Dashboard PM override reconciles P228 without inflating operational PM mismatch',async()=>{
  const operational=Array.from({length:16},(_,i)=>i===15
    ? {...row(i+1,'Dian R.P'),code:'P228',name:'Shockwave'}
    : row(i+1,'Dian R.P'));
  const snapshot:PublishedManagerRow[]=operational.map((p,i)=>({
    project_code:p.code,name:p.name,status:p.status,project_id:p.id,
    pm_name:'Dian R.P',source_pm_name:i===15?'PM Lain':'Dian R.P',link_state:'linked',
  }));
  let queries=0;
  const ids=operational.map(p=>p.id);
  const db={query:async(sql:string,values:unknown[])=>{
    queries++;
    assert.deepEqual(values,[ids]);
    if(queries===2){
      assert.match(sql,/WITH report AS/);
      assert.match(sql,/native AS/);
      assert.match(sql,/projectPmUnitJoins|pm_master/);
      return {rows:snapshot};
    }
    return {rows:operational};
  }} as unknown as Pool;
  const result=await summarizeProjectsByManager(db,ids,'Dian R. P',true);
  assert.equal(result.total,16);
  assert.equal(result.sources.length,16);
  assert.match(result.answer,/workbook mentah: 15 baris/);
  assert.match(result.answer,/Total proyek operasional berdasarkan PM efektif: 16/);
  assert.match(result.answer,/Ada 1 label PM yang berbeda/);
  assert.match(result.answer,/P228: PM workbook = "PM Lain"; PM operasional = "Dian R.P"/);
  assert.doesNotMatch(result.answer,/Total proyek operasional dengan PM ini dalam scope: 15/);
  assert.ok(result.sources.includes('P228'));
});
test('Dashboard native workflow project counts when absent from published workbook',async()=>{
  const operational=Array.from({length:16},(_,i)=>row(i+1,'Dian R.P'));
  const snapshot:PublishedManagerRow[]=[
    ...operational.slice(0,15).map(p=>({
      project_code:p.code,name:p.name,status:p.status,project_id:p.id,
      pm_name:'Dian R.P',source_pm_name:'Dian R.P',link_state:'linked' as const,
    })),
    {project_code:operational[15].code,name:operational[15].name,
      status:'active',project_id:operational[15].id,pm_name:'Dian R.P',
      source_pm_name:null,link_state:'current_only'},
  ];
  let queries=0;
  const ids=operational.map(p=>p.id);
  const db={query:async()=>{
    queries++;
    return {rows:queries===1?operational:snapshot};
  }} as unknown as Pool;
  const result=await summarizeProjectsByManager(db,ids,'Dian R. P',true);
  assert.equal(result.total,16);
  assert.equal(result.sources.length,16);
  assert.match(result.answer,/workbook mentah: 15 baris/);
  assert.match(result.answer,/1 merupakan proyek operasional tambahan/);
  assert.match(result.answer,/proyek operasional belum ada di snapshot/);
});
