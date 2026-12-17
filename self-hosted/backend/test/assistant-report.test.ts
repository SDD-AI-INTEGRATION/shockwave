import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ProjectHealth } from '../src/insights.js';
import { selectAssistantReportRows, assistantReportKinds } from '../src/assistant-report.js';

function sample(overrides:Partial<ProjectHealth>):ProjectHealth {
  return {
    id:'00000000-0000-0000-0000-000000000001',
    code:'C233-839240076',name:'Uji Proyek Terlambat',
    customer:'Perusahaan Uji',status:'active',manager_id:'manager',
    manager_name:'PM',pillar:'IT',start_date:'2026-01-01',
    end_date:'2026-03-01',progress:0,week:1,plan:null,actual:null,
    deviation:null,days_to_end:-200,days_late:200,report_updated_at:null,
    finance:{contract_value:999999,billed:0,paid:0,outstanding:0,unbilled:0},
    risks:{open:1,high:1},issues_open:0,actions:{open:0,overdue:0},
    documents:{needs_review:0,failed:0,bast_verified:0},
    approvals_pending:0,warnings:[{level:'red',code:'late',message:'Lewat target'}],rag:'red',
    ...overrides,
  };
}
const rows=[
  sample({}),
  sample({id:'00000000-0000-0000-0000-000000000002',code:'C001-613260093',
    status:'completed',days_late:0,days_to_end:0,rag:'green',progress:100,risks:{open:0,high:0}}),
  sample({id:'00000000-0000-0000-0000-000000000003',code:'C001-639240078',
    status:'active',days_late:0,days_to_end:12,rag:'green',progress:30,risks:{open:0,high:0}}),
];
test('export covers all scoped projects rather than a 16-item LLM sample',()=>{
  const many=Array.from({length:217},(_,i)=>sample({
    id:String(i).padStart(36,'0'),code:'C'+String(i).padStart(3,'0')+'-839240076',
  }));
  assert.equal(selectAssistantReportRows(many,'all',true).length,217);
});
test('delayed and active reports include only eligible project statuses',()=>{
  assert.deepEqual(selectAssistantReportRows(rows,'delayed',true).map(r=>r.code),['C233-839240076']);
  assert.equal(selectAssistantReportRows(rows,'active',true).length,2);
  assert.deepEqual(selectAssistantReportRows(rows,'completed',true).map(r=>r.code),['C001-613260093']);
  assert.equal(selectAssistantReportRows(rows,'no_progress',true).length,1);
  assert.equal(selectAssistantReportRows(rows,'high_risk',true).length,1);
});
test('risk export cannot bypass risk permission and other exports redact high-risk counts',()=>{
  assert.throws(()=>selectAssistantReportRows(rows,'high_risk',false),/Akses daftar risiko/);
  const safe=selectAssistantReportRows(rows,'all',false);
  assert.equal(safe[0].high_risks,null);
  assert.doesNotMatch(safe.map(r=>r.note).join(' '),/risiko tinggi/);
  assert.ok(!JSON.stringify(safe).includes('999999'),'Finance fields must never leak');
});
test('all advertised report categories are supported by the selector',()=>{
  for(const kind of assistantReportKinds) {
    if(kind!=='high_risk')assert.doesNotThrow(()=>selectAssistantReportRows(rows,kind,false));
  }
});

test('extra PMO report categories respect timeline and operations permissions',()=>{
  assert.deepEqual(selectAssistantReportRows(rows,'due_soon',true).map(row=>row.code),['C001-639240078']);
  assert.equal(selectAssistantReportRows(rows,'no_report',true,true).length,2);
  assert.throws(()=>selectAssistantReportRows(rows,'no_report',true,false),/Akses laporan operasional/);
  const limited=selectAssistantReportRows(rows,'all',false,false);
  assert.ok(limited.every(row=>row.last_report===null));
  assert.ok(limited.every(row=>row.rag==='-'));
});
