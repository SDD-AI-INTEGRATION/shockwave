import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Pool} from 'pg';
import {
  requestedProjectManager,selectProjectsByManager,summarizeProjectsByManager,
  type AssistantManagerProject,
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
    assert.match(sql,/source_values->>28/);
    assert.match(sql,/portfolio_active_publication/);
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
