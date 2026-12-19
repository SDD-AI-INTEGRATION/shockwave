import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,randomBytes} from 'node:crypto';
import {migrate} from '../src/migrate.js';
import {Pool} from 'pg';
import {assistantMemoryEnabled,assistantScopeFingerprint,appendAssistantTurn,getAssistantConversation,listAssistantConversations,deleteAssistantConversation} from '../src/assistant-memory.js';
import {buildKnowledgeChunks,upsertKnowledgeChunks,pruneKnowledgeChunks,searchAssistantKnowledge} from '../src/assistant-knowledge.js';
import type {User} from '../src/security.js';
import type {IntelligenceProject} from '../src/assistant-intelligence.js';

// Integration tests run against an isolated, fully migrated schema. The CI
// DATABASE_URL points to an empty database, not a pre-seeded application.
async function isolatedDatabase(){
  const administrator=new Pool({connectionString:process.env.DATABASE_URL});
  const schema='test_'+randomUUID().replaceAll('-','');
  await administrator.query('CREATE SCHEMA '+schema);
  const pool=new Pool({connectionString:process.env.DATABASE_URL,options:'-c search_path='+schema+',public'});
  try{await migrate(pool);}
  catch(error){await pool.end();await administrator.query('DROP SCHEMA IF EXISTS '+schema+' CASCADE');await administrator.end();throw error;}
  return {pool,cleanup:async()=>{
    await pool.end();
    try{await administrator.query('DROP SCHEMA IF EXISTS '+schema+' CASCADE');}
    finally{await administrator.end();}
  }};
}

const owner:User={id:randomUUID(),email:'qa@example.test',name:'QA',role:'pm',
  access_group:{id:randomUUID(),name:'Staff',menus:['assistant','operations'],edit:false,approve:false,
    permissions:{assistant:['read'],operations:['read']}}};
test('scope fingerprint changes when project ACL or module permission changes',()=>{
  const a=randomUUID(),b=randomUUID();
  assert.equal(assistantScopeFingerprint(owner,[a,b]),assistantScopeFingerprint(owner,[b,a]));
  assert.notEqual(assistantScopeFingerprint(owner,[a]),assistantScopeFingerprint(owner,[a,b]));
  assert.notEqual(assistantScopeFingerprint({...owner,role:'admin'},[a]),assistantScopeFingerprint(owner,[a]));
  assert.notEqual(assistantScopeFingerprint({...owner,access_group:{...owner.access_group!,menus:['assistant'],
    permissions:{assistant:['read']}}},[a]),assistantScopeFingerprint(owner,[a]));
});
test('memory opt-in requires a minimum-length secret',()=>{
  const before=process.env.ASSISTANT_MEMORY_KEY;
  try{
    delete process.env.ASSISTANT_MEMORY_KEY;
    assert.equal(assistantMemoryEnabled(),false);
    process.env.ASSISTANT_MEMORY_KEY='not-long-enough';
    assert.equal(assistantMemoryEnabled(),false);
    process.env.ASSISTANT_MEMORY_KEY=randomBytes(48).toString('hex');
    assert.equal(assistantMemoryEnabled(),true);
  }finally{if(before===undefined)delete process.env.ASSISTANT_MEMORY_KEY;else process.env.ASSISTANT_MEMORY_KEY=before;}
});
const scoped:IntelligenceProject&{id:string}={
  id:randomUUID(),code:'QA-123',name:'Synthetic Operations',status:'active',progress:30,days_to_end:-2,
  warnings:[{code:'late',level:'red',message:'Tenggat melewati 2 hari'}],
  open_issues:[{description:'Kendala synthetic',impact:'medium',action:'Eskalasi',pic:'QA',due:'2026-12-19'}],
  open_risks:[{risk:'Keterlambatan UAT',severity:'high',response:'Perbaikan',pic:'QA'}],
  overdue_actions:[],last_report:null,
  verified_documents:[{name:'BAST synthetic',category:'bast',fields:{contract_value:'900000'}}],
};
test('knowledge chunks separate permission categories and do not ingest financial extracted fields',()=>{
  const chunks=buildKnowledgeChunks([scoped]);
  assert.ok(chunks.find(x=>x.required_menu==='risks'));
  assert.ok(chunks.find(x=>x.required_menu==='operations'));
  assert.ok(chunks.find(x=>x.required_menu==='documents'));
  assert.equal(chunks.some(x=>x.excerpt.includes('900000')),false);
  assert.ok(chunks.every(x=>x.content_sha.length===64));
});
test('integration: encrypted memory belongs to user and current scope, and can be deleted', {skip:!process.env.DATABASE_URL},async()=>{
  const {pool,cleanup}=await isolatedDatabase();
  const saved=process.env.ASSISTANT_MEMORY_KEY;
  process.env.ASSISTANT_MEMORY_KEY=randomBytes(48).toString('hex');
  try{
    const {rows:[user]}=await pool.query("INSERT INTO users(email,name,password_hash,role) VALUES($1,'QA','synthetic hash','admin') RETURNING id",
      ['assistant-memory-'+randomUUID()+'@example.test']);
    const actor={...owner,id:user.id,role:'admin' as const};
    const scope=[randomUUID()];
    const first=await appendAssistantTurn(pool,actor,scope,{question:'QA question',answer:'QA answer',mode:'ai'});
    assert.ok(first.conversation_id);
    const loaded=await getAssistantConversation(pool,actor,scope,first.conversation_id!);
    assert.equal(loaded.turns[0].answer,'QA answer');
    assert.ok((await listAssistantConversations(pool,actor,scope)).length>0);
    await assert.rejects(getAssistantConversation(pool,actor,[randomUUID()],first.conversation_id!));
    await assert.rejects(getAssistantConversation(pool,{...actor,id:randomUUID()},scope,first.conversation_id!));
    const {rows}=await pool.query("SELECT question_encrypted::text AS ciphertext FROM assistant_conversation_turns WHERE conversation_id=$1",
      [first.conversation_id]);
    assert.ok(!rows[0].ciphertext.includes('QA question'));
    await deleteAssistantConversation(pool,actor,first.conversation_id!);
    await assert.rejects(getAssistantConversation(pool,actor,scope,first.conversation_id!));
    await pool.query('DELETE FROM users WHERE id=$1',[user.id]);
  }finally{if(saved===undefined)delete process.env.ASSISTANT_MEMORY_KEY;else process.env.ASSISTANT_MEMORY_KEY=saved;await cleanup();}
});
test('integration: indexed knowledge rejects unauthorized project IDs and module menus', {skip:!process.env.DATABASE_URL},async()=>{
  const {pool,cleanup}=await isolatedDatabase();
  try{
    const {rows:[admin]}=await pool.query("INSERT INTO users(email,name,password_hash,role) VALUES($1,'QA','synthetic hash','admin') RETURNING id",
      ['assistant-knowledge-'+randomUUID()+'@example.test']);
    const project=await pool.query("INSERT INTO projects(code,name,customer,status,start_date,end_date,progress,manager_id) VALUES($1,'Synthetic Project','Synthetic','active','2026-01-01','2027-01-01',30,$2) RETURNING id",
      ['QA'+Math.floor(Math.random()*1e8),admin.id]);
    const input={...scoped,id:project.rows[0].id};
    try{
      await upsertKnowledgeChunks(pool,buildKnowledgeChunks([input]));
      const noRisk=await searchAssistantKnowledge(pool,'Keterlambatan',[input.id],['operations'],24);
      assert.ok(noRisk.every(h=>h.source!=='Risk Register'));
      const risk=await searchAssistantKnowledge(pool,'Keterlambatan',[input.id],['risks'],24);
      assert.ok(risk.some(h=>h.source==='Risk Register'));
      assert.deepEqual(await searchAssistantKnowledge(pool,'Keterlambatan',[randomUUID()],['risks']),[]);
      await pruneKnowledgeChunks(pool,[{...input,open_risks:[]}],['risks']);
      const removed=await searchAssistantKnowledge(pool,'Keterlambatan',[input.id],['risks'],24);
      assert.ok(removed.every(h=>h.source!=='Risk Register'));
    }finally{await pool.query('DELETE FROM projects WHERE id=$1',[input.id]);await pool.query('DELETE FROM users WHERE id=$1',[admin.id]);}
  }finally{await cleanup();}
});
