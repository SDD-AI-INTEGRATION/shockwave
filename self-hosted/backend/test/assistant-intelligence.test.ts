import {test} from 'node:test';
import assert from 'node:assert/strict';
import {
  queryTerms,isRadarQuestion,isAnalyticalQuestion,projectEvidence,retrieveEvidence,
  citedEvidence,proactiveSignals,formatRadar,type IntelligenceProject,
} from '../src/assistant-intelligence.js';
import {selectReasoningEffort} from '../src/openai-assistant.js';
import {resolveAssistantQuestion} from '../src/assistant.js';

const p: IntelligenceProject={
  code:'C001-123456789',name:'Implementasi Network',status:'active',progress:35,days_to_end:-4,
  report_updated_at:'2026-12-01T00:00:00.000Z',
  warnings:[{code:'behind',level:'red',message:'WBS tertinggal dari baseline'}],
  open_issues:[{description:'Akses server belum diberikan',impact:'high',action:'Minta approval',pic:'Tim Infra',due:'2026-12-12'}],
  open_risks:[{risk:'Keterlambatan instalasi',severity:'high',response:'Penjadwalan ulang',pic:'PM'}],
  overdue_actions:[{text:'Konfirmasi akses',pic:'Infra',due:'2026-12-10',source:'Rapat'}],
  last_report:{week:49,notes:'Menunggu akses',done:'Desain selesai',todo:'Instalasi',next:'Eskalasi'},
  verified_documents:[{name:'BAST Test',category:'bast',fields:{contract_value:'999999999',secret:'do-not-index'}}],
};
test('evidence search ranks direct issue matches and does not index verified finance fields',()=>{
  const evidence=retrieveEvidence('apa kendala akses server?', [p],8);
  assert.equal(evidence[0].section,'issue');
  assert.match(evidence[0].excerpt,/Akses server/);
  const all=projectEvidence(p);
  assert.equal(all.some(e=>e.excerpt.includes('999999999')||e.excerpt.includes('do-not-index')),false);
  assert.ok(all.every(e=>e.code===p.code && e.citation.includes(p.code)));
});
test('retrieval cannot access any project not explicitly passed by the RBAC caller',()=>{
  const forbidden={...p,code:'C999-999999999',name:'Private Portfolio'};
  const allowed=retrieveEvidence('Private Portfolio risk',[p],12);
  assert.ok(allowed.every(e=>e.code!==forbidden.code));
  assert.deepEqual(retrieveEvidence('Private Portfolio risk',[],12),[]);
  assert.ok(retrieveEvidence('risk',[p,forbidden],2).length<=2);
});
test('grounded citations only include sources from authorized answer-mentioned projects',()=>{
  const evidence=projectEvidence(p);
  assert.equal(citedEvidence('No matching project',evidence).length,0);
  assert.ok(citedEvidence('See C001-123456789',evidence).length>0);
  assert.ok(citedEvidence('See C001-123456789',evidence).every(e=>e.code===p.code));
});
test('radar alerts are deterministic, project-scoped and avoid unverified root causes',()=>{
  const alerts=proactiveSignals([p], '2026-12-19');
  assert.ok(alerts.some(a=>a.severity==='critical'));
  assert.ok(alerts.some(a=>a.source==='Risk Register'));
  assert.match(formatRadar(alerts,1),/Indikator bukan root cause/);
  assert.ok(proactiveSignals([{...p,status:'completed'}],'2026-12-19').length===0);
  assert.ok(proactiveSignals([],'2026-12-19').length===0);
});
test('intent-aware reasoning allocates more effort only for analytical prompts',()=>{
  assert.equal(selectReasoningEffort('Halo, ringkas status proyek'), 'low');
  assert.equal(selectReasoningEffort('Analisis penyebab keterlambatan proyek'), 'medium');
  assert.equal(selectReasoningEffort('Analisis mendalam root cause proyek'), 'high');
  assert.equal(selectReasoningEffort('Ringkas lampiran',true), 'medium');
  assert.equal(isRadarQuestion('Radar proyek: deteksi dini risiko'),true);
  assert.equal(isAnalyticalQuestion('Analisis keterlambatan'),true);
  assert.ok(queryTerms('Apa kendala proyek?').includes('kendala'));
});
test('contextual follow-ups may inherit a code only from a user message',()=>{
  const history=[{role:'user' as const,content:'Bahas proyek C001-123456789'},{role:'assistant' as const,content:'OK'}];
  assert.match(resolveAssistantQuestion('Kenapa terlambat?',history),/C001-123456789/);
  assert.match(resolveAssistantQuestion('Siapa PIC-nya?',history),/C001-123456789/);
  assert.equal(resolveAssistantQuestion('Kenapa terlambat?',[{role:'assistant',content:'C001-123456789'}]),'Kenapa terlambat?');
});
