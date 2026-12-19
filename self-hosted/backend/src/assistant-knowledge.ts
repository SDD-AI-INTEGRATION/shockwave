import {createHash} from 'node:crypto';
import OpenAI from 'openai';
import type {Pool,PoolClient} from 'pg';
import {projectEvidence,type IntelligenceProject,type Evidence} from './assistant-intelligence.js';

type Chunk={project_id:string;source_key:string;required_menu:string;source_name:string;excerpt:string;content_sha:string};
export function buildKnowledgeChunks(projects:(IntelligenceProject&{id:string})[]):Chunk[]{
  return projects.flatMap(project=>projectEvidence(project).map((e)=>{
    const source_key=e.section+':'+createHash('sha256').update(e.source+'|'+e.excerpt).digest('hex').slice(0,32);
    const required_menu=e.section==='risk'?'risks':
      e.section==='issue'||e.section==='report'?'operations':
      e.section==='action'?'actions':e.section==='document'?'documents':
      e.section==='warning'&&e.source.includes('(behind)')?'operations':'assistant';
    return {project_id:project.id,source_key,required_menu,source_name:e.source,excerpt:e.excerpt.slice(0,2000),
      content_sha:createHash('sha256').update(e.excerpt).digest('hex')};
  }));
}
export async function upsertKnowledgeChunks(db:Pool|PoolClient,chunks:Chunk[]){
  if(!chunks.length)return 0;
  const sql="INSERT INTO assistant_knowledge_chunks(project_id,source_key,required_menu,source_name,excerpt,content_sha) "+
    "SELECT x.project_id,x.source_key,x.required_menu,x.source_name,x.excerpt,x.content_sha "+
    "FROM jsonb_to_recordset($1::jsonb) AS x(project_id uuid,source_key text,required_menu text,source_name text,excerpt text,content_sha text) "+
    "ON CONFLICT(project_id,source_key) DO UPDATE SET "+
    "source_name=EXCLUDED.source_name,required_menu=EXCLUDED.required_menu,excerpt=EXCLUDED.excerpt, "+
    "embedding_model=CASE WHEN assistant_knowledge_chunks.content_sha=EXCLUDED.content_sha THEN assistant_knowledge_chunks.embedding_model ELSE NULL END, "+
    "content_sha=EXCLUDED.content_sha,indexed_at=now()";
  for(let i=0;i<chunks.length;i+=250)await db.query(sql,[JSON.stringify(chunks.slice(i,i+250))]);
  return chunks.length;
}
export async function pruneKnowledgeChunks(db:Pool|PoolClient,projects:(IntelligenceProject&{id:string})[],menus:string[]){
  if(!projects.length)return 0;
  const allowed=[...new Set(['assistant',...menus])].filter(m=>['assistant','operations','risks','actions','documents'].includes(m));
  const selected=new Set(buildKnowledgeChunks(projects).filter(c=>allowed.includes(c.required_menu))
    .map(c=>c.project_id+'|'+c.source_key));
  const {rows}=await db.query<{id:number;project_id:string;source_key:string}>(
    "SELECT id,project_id,source_key FROM assistant_knowledge_chunks WHERE project_id=ANY($1::uuid[]) AND required_menu=ANY($2::text[])",
    [projects.map(p=>p.id),allowed]);
  const expired=rows.filter(r=>!r.source_key.startsWith('verified-doc:') && !selected.has(r.project_id+'|'+r.source_key)).map(r=>r.id);
  if(!expired.length)return 0;
  await db.query("DELETE FROM assistant_knowledge_chunks WHERE id=ANY($1::bigint[])",[expired]);
  return expired.length;
}
/** Opt-in, verified scanned document excerpts; omit lines containing financial or secret terms. */
export function safeDocumentPassages(text:string,maximum=6):string[]{
  const sensitive=/\b(kontrak|nominal|nilai kontrak|invoice|rekening|account number|bank account|billing|tagihan|npwp|nik|password|kata sandi|secret|token|api[ _-]?key|private key|credential|gaji|salary|pin)\b|rp\s?[0-9]|[0-9]{12,}/i;
  const lines=text.split(/\r?\n/).map(line=>line.trim()).filter(line=>line.length>=15&&!sensitive.test(line));
  const passages:string[]=[];
  for(let i=0;i<lines.length&&passages.length<maximum;i++){
    const value=lines[i].replace(/[\u0000-\u001f\u007f]/g,' ').slice(0,600);
    if(value.length>=15)passages.push(value);
  }
  return passages;
}
export async function indexVerifiedDocumentPassages(db:Pool,projectIds:string[]){
  if(process.env.ASSISTANT_DOCUMENT_RAG_ENABLED!=='true'||!projectIds.length)return 0;
  const {rows}=await db.query<{id:string;project_id:string;name:string;raw_text:string}>(
    "SELECT id,project_id,name,left(raw_text,12000) AS raw_text FROM documents "+
    "WHERE project_id=ANY($1::uuid[]) AND status='verified' AND deleted_at IS NULL "+
    "AND scan_state='clean' AND category NOT IN ('contract','finance','invoice','payroll') "+
    "AND length(raw_text)>20 ORDER BY verified_at DESC LIMIT 100",[projectIds]);
  const chunks:Chunk[]=rows.flatMap(d=>safeDocumentPassages(d.raw_text).map((excerpt,i)=>({
    project_id:d.project_id,
    source_key:'verified-doc:'+d.id+':'+i,
    required_menu:'documents',
    source_name:d.name+' / Kutipan '+(i+1),
    excerpt,content_sha:createHash('sha256').update(excerpt).digest('hex'),
  })));
  return upsertKnowledgeChunks(db,chunks);
}

const DIMENSION=1536;
function embeddingsEnabled(){return process.env.ASSISTANT_EMBEDDINGS_ENABLED==='true'&&Boolean(process.env.OPENAI_API_KEY);}
function client(){return new OpenAI({apiKey:process.env.OPENAI_API_KEY,baseURL:'https://api.openai.com/v1',timeout:30000,maxRetries:0});}
async function embed(text:string){
  const response=await client().embeddings.create({model:'text-embedding-3-small',input:text,dimensions:DIMENSION});
  const values=response.data[0]?.embedding;
  if(!values||values.length!==DIMENSION||values.some(v=>!Number.isFinite(v)))throw new Error('Invalid embedding');
  return '['+values.join(',')+']';
}
export async function syncKnowledgeEmbeddings(db:Pool,max=30){
  if(!embeddingsEnabled())return {enabled:false,updated:0};
  const hasVector=await db.query("SELECT EXISTS(SELECT 1 FROM information_schema.columns WHERE table_name='assistant_knowledge_chunks' AND column_name='embedding') AS enabled");
  if(!hasVector.rows[0].enabled)return {enabled:false,updated:0};
  const {rows}=await db.query<{id:number;excerpt:string}>(
    "SELECT id,excerpt FROM assistant_knowledge_chunks WHERE embedding_model IS NULL ORDER BY indexed_at DESC LIMIT $1",
    [Math.max(1,Math.min(max,100))]);
  let updated=0;
  for(const row of rows){
    try{
      const vector=await embed(row.excerpt);
      await db.query("UPDATE assistant_knowledge_chunks SET embedding=$2::vector,embedding_model='text-embedding-3-small' WHERE id=$1",
        [row.id,vector]);updated++;
    }catch{break;}
  }
  return {enabled:true,updated};
}
export type KnowledgeHit=Evidence&{project_id:string;score:number};
export async function searchAssistantKnowledge(db:Pool,question:string,projectIds:string[],menus:string[],limit=12):Promise<KnowledgeHit[]>{
  if(!projectIds.length)return [];
  const allowed=[...new Set(['assistant',...menus])].filter(m=>['assistant','operations','risks','actions','documents'].includes(m));
  const params:[string[],string[],string,number]=[projectIds,allowed,question.slice(0,1000),Math.max(1,Math.min(limit,24))];
  let vector:string|null=null;
  if(embeddingsEnabled()&&question.trim().length>=3){
    try{
      const available=await db.query("SELECT EXISTS(SELECT 1 FROM information_schema.columns WHERE table_name='assistant_knowledge_chunks' AND column_name='embedding') AS enabled");
      if(available.rows[0].enabled)vector=await embed(question.slice(0,1000));
    }catch{vector=null;}
  }
  const base=" FROM assistant_knowledge_chunks k JOIN projects p ON p.id=k.project_id "+
    "WHERE k.project_id=ANY($1::uuid[]) AND k.required_menu=ANY($2::text[]) AND p.archived_at IS NULL "+
    "AND (k.source_key NOT LIKE 'verified-doc:%' OR EXISTS (SELECT 1 FROM documents d "+
    "WHERE d.id::text=split_part(k.source_key,':',2) AND d.project_id=k.project_id "+
    "AND d.status='verified' AND d.deleted_at IS NULL AND d.scan_state='clean')) ";
  const lexical="SELECT k.project_id,p.code,k.source_name,k.excerpt, "+
    "ts_rank(k.search_document,plainto_tsquery('simple',$3)) AS score "+
    base+"AND k.search_document @@ plainto_tsquery('simple',$3) ORDER BY score DESC,k.id DESC LIMIT $4";
  const hybrid="SELECT k.project_id,p.code,k.source_name,k.excerpt, "+
    "CASE WHEN k.embedding IS NOT NULL AND k.embedding_model='text-embedding-3-small' THEN 1/(1+(k.embedding <=> $5::vector)) "+
    "ELSE ts_rank(k.search_document,plainto_tsquery('simple',$3)) END AS score "+
    base+"ORDER BY score DESC,k.id DESC LIMIT $4";
  type Row={project_id:string;code:string;source_name:string;excerpt:string;score:number};
  let rows:Row[];
  try{rows=(await db.query<Row>(vector?hybrid:lexical,vector?[...params,vector]:params)).rows;}
  catch(e){if(!vector)throw e;rows=(await db.query<Row>(lexical,params)).rows;}
  return rows.map(row=>({code:row.code,project_id:row.project_id,section:'knowledge',source:row.source_name,
    excerpt:row.excerpt,citation:row.code+' / '+row.source_name,score:Number(row.score)}));
}

/** Periodically backfill embeddings for existing chunks; never index unscoped raw files. */
export function startAssistantEmbeddingSync(db:Pool){
  if(!embeddingsEnabled())return ()=>{};
  let running=false;
  const run=async()=>{
    if(running)return;
    running=true;
    try{await syncKnowledgeEmbeddings(db,20);}
    catch(error){console.warn('Assistant embedding sync: retry on next interval');}
    finally{running=false;}
  };
  const first=setTimeout(()=>void run(),60000);
  const timer=setInterval(()=>void run(),15*60000);
  first.unref();timer.unref();
  return ()=>{clearTimeout(first);clearInterval(timer);};
}
