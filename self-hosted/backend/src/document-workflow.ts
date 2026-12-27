import {BadRequestException} from '@nestjs/common';
import type {PoolClient} from 'pg';
const romans=['I','II','III','IV','V','VI','VII','VIII','IX','X','XI','XII'];
export function riskDate(date:string){
  const parsed=new Date(date+'T00:00:00Z');
  if(!/^20\d\d-\d\d-\d\d$/.test(date)||!Number.isFinite(parsed.getTime())||parsed.toISOString().slice(0,10)!==date)throw new BadRequestException('Tanggal penilaian risiko tidak valid.');
  return {year:parsed.getUTCFullYear(),roman:romans[parsed.getUTCMonth()]};
}
export async function riskNumber(c:PoolClient,date:string){
  const {year,roman}=riskDate(date);
  const {rows:[r]}=await c.query('INSERT INTO risk_document_sequences(year,last_number) VALUES($1,1) ON CONFLICT(year) DO UPDATE SET last_number=risk_document_sequences.last_number+1 RETURNING last_number',[year]);
  return String(r.last_number).padStart(3,'0')+'/PR/PMO-SDD/'+roman+'/'+year;
}
export function balancedWeights(data:unknown){
  const phases=(data as {phases?:{items?:{w?:unknown}[]}[]}|null)?.phases;
  if(!Array.isArray(phases))return false;
  let total=0,count=0;
  for(const phase of phases){
    if(!Array.isArray(phase?.items))return false;
    for(const item of phase.items){
      const raw=typeof item?.w==='number'||typeof item?.w==='string'?String(item.w).trim().replace(',','.'): '';
      const n=Number(raw);
      if(!/^\d+(\.\d+)?$/.test(raw)||!Number.isFinite(n)||n<0||n>100)return false;
      total+=n;count++;
    }
  }
  return count>0&&Math.abs(total-100)<1e-8;
}
function textRevision(kind:string,data:Record<string,unknown>){
  if(kind==='logbook'){
    const entries=Array.isArray(data.entries)?data.entries.map((e:Record<string,unknown>)=>({id:e.id,date:e.date,activity:e.activity,owner:e.owner,result:e.result,type:e.type,legacyKey:e.legacyKey,wbsUid:e.wbsUid,wbsCode:e.wbsCode,wbsName:e.wbsName,category:e.category,impact:e.impact,targetDate:e.targetDate,status:e.status,followup:e.followup,
      files:Array.isArray(e.files)?e.files.map((f:Record<string,unknown>)=>({id:f.id,name:f.name})):[]})):[];
    return {projectId:data.projectId,week:data.week,entries,legacyDeleted:data.legacyDeleted};
  }
  if(kind==='lesson-learned')return {data:data.data,status:data.status,templateVersion:data.templateVersion,formCode:data.formCode};
  if(kind==='operations')return {phases:data.phases};
  if(kind==='bast')return {kind:data.kind,projectId:data.projectId,fields:data.fields,billing:data.billing};
  return {projectId:data.projectId,fields:data.fields,risks:data.risks,followups:data.followups};
}
export async function recordRevision(c:PoolClient,kind:string,id:string,version:number,owner:string|null,project:string|null,actor:string,event:string,data:Record<string,unknown>){
  const text=JSON.stringify(textRevision(kind,data));
  // Metadata persists for all versions. Text storage is bounded; attachment bodies are not duplicated.
  const content=Buffer.byteLength(text,'utf8')<=60000?text:null;
  await c.query(`INSERT INTO workspace_document_revisions(kind,document_id,version,owner_id,project_id,actor_id,event,content_hash,content)
    VALUES($1,$2,$3,$4,$5,$6,$7,encode(pg_catalog.sha256(pg_catalog.convert_to(($8::jsonb)::text,'UTF8')),'hex'),CASE WHEN octet_length(($9::jsonb)::text)<=65536 THEN $9::jsonb ELSE NULL END)`,[kind,id,version,owner,project,actor,event,JSON.stringify(data),content]);
  await c.query('UPDATE workspace_document_revisions SET content=NULL WHERE kind=$1 AND document_id=$2 AND version<=$3-20 AND content IS NOT NULL',[kind,id,version]);
}
