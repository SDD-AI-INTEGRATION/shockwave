import {createCipheriv,createDecipheriv,createHash,randomBytes,randomUUID} from 'node:crypto';
import {ForbiddenException,NotFoundException,ServiceUnavailableException} from '@nestjs/common';
import type {Pool} from 'pg';
import type {User} from './security.js';

const MAX_TURNS=100, MAX_CONVERSATIONS=50;
export function assistantMemoryEnabled(){return (process.env.ASSISTANT_MEMORY_KEY?.length||0)>=32;}
function key(){
  const secret=process.env.ASSISTANT_MEMORY_KEY;
  if(!secret||secret.length<32)throw new ServiceUnavailableException('Memori percakapan belum diaktifkan administrator.');
  return createHash('sha256').update(secret,'utf8').digest();
}
function encrypt(value:string):Buffer{
  const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key(),iv);
  const data=Buffer.concat([cipher.update(value,'utf8'),cipher.final()]);
  return Buffer.concat([iv,cipher.getAuthTag(),data]);
}
function decrypt(value:Buffer):string{
  const iv=value.subarray(0,12),tag=value.subarray(12,28),ciphertext=value.subarray(28);
  const decipher=createDecipheriv('aes-256-gcm',key(),iv);decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext),decipher.final()]).toString('utf8');
}
export function assistantScopeFingerprint(user:User,projectIds:string[]){
  const acl=user.access_group;
  return createHash('sha256').update(JSON.stringify({
    role:user.role,group:acl?.id??null,permissions:acl?.permissions??null,
    ids:[...new Set(projectIds)].sort(),
  })).digest('hex');
}
export type MemoryTurn={question:string;answer:string;mode:string;created_at:string};
export async function listAssistantConversations(db:Pool,user:User,ids:string[]){
  if(!assistantMemoryEnabled())return [];
  const fingerprint=assistantScopeFingerprint(user,ids);
  const {rows}=await db.query<{id:string;updated_at:string}>(
    "SELECT id,updated_at::text FROM assistant_conversations WHERE user_id=$1 AND scope_fingerprint=$2 AND updated_at>now()-interval '30 days' ORDER BY updated_at DESC LIMIT $3",
    [user.id,fingerprint,MAX_CONVERSATIONS]);
  const result:{id:string;updated_at:string;title:string}[]=[];
  for(const row of rows){
    const first=await db.query<{question_encrypted:Buffer}>(
      "SELECT question_encrypted FROM assistant_conversation_turns WHERE conversation_id=$1 ORDER BY id LIMIT 1",[row.id]);
    if(first.rows[0])result.push({id:row.id,updated_at:row.updated_at,title:decrypt(first.rows[0].question_encrypted).slice(0,90)});
  }
  return result;
}
export async function getAssistantConversation(db:Pool,user:User,ids:string[],conversationId:string){
  if(!assistantMemoryEnabled())throw new ServiceUnavailableException('Memori percakapan belum diaktifkan.');
  const fingerprint=assistantScopeFingerprint(user,ids);
  const check=await db.query(
    "SELECT 1 FROM assistant_conversations WHERE id=$1 AND user_id=$2 AND scope_fingerprint=$3 AND updated_at>now()-interval '30 days'",
    [conversationId,user.id,fingerprint]);
  if(!check.rowCount)throw new NotFoundException('Percakapan tidak tersedia untuk akses saat ini.');
  const {rows}=await db.query<{question_encrypted:Buffer;answer_encrypted:Buffer;mode:string;created_at:string}>(
    "SELECT question_encrypted,answer_encrypted,mode,created_at::text FROM assistant_conversation_turns WHERE conversation_id=$1 ORDER BY id DESC LIMIT $2",
    [conversationId,MAX_TURNS]);
  return {id:conversationId,turns:rows.reverse().map(row=>({
    question:decrypt(row.question_encrypted),answer:decrypt(row.answer_encrypted),mode:row.mode,created_at:row.created_at,
  }))};
}
export async function appendAssistantTurn(db:Pool,user:User,ids:string[],data:{
  conversation_id?:string|null;question:string;answer:string;mode:string;
}){
  if(!assistantMemoryEnabled())return {enabled:false,conversation_id:null};
  const fingerprint=assistantScopeFingerprint(user,ids),conversationId=data.conversation_id??randomUUID();
  const client=await db.connect();
  try{
    await client.query('BEGIN');
    if(data.conversation_id){
      const checked=await client.query(
        "SELECT 1 FROM assistant_conversations WHERE id=$1 AND user_id=$2 AND scope_fingerprint=$3 AND updated_at>now()-interval '30 days' FOR UPDATE",
        [conversationId,user.id,fingerprint]);
      if(!checked.rowCount)throw new ForbiddenException('Percakapan tidak tersedia untuk akses saat ini.');
    }else await client.query(
      "INSERT INTO assistant_conversations(id,user_id,scope_fingerprint) VALUES($1,$2,$3)",
      [conversationId,user.id,fingerprint]);
    await client.query("INSERT INTO assistant_conversation_turns(conversation_id,question_encrypted,answer_encrypted,mode) VALUES($1,$2,$3,$4)",
      [conversationId,encrypt(data.question.slice(0,2000)),encrypt(data.answer.slice(0,16000)),data.mode]);
    await client.query("UPDATE assistant_conversations SET updated_at=now() WHERE id=$1",[conversationId]);
    await client.query(
      "DELETE FROM assistant_conversation_turns WHERE conversation_id=$1 AND id NOT IN (SELECT id FROM assistant_conversation_turns WHERE conversation_id=$1 ORDER BY id DESC LIMIT $2)",
      [conversationId,MAX_TURNS]);
    await client.query(
      "DELETE FROM assistant_conversations WHERE user_id=$1 AND id NOT IN (SELECT id FROM assistant_conversations WHERE user_id=$1 ORDER BY updated_at DESC LIMIT $2)",
      [user.id,MAX_CONVERSATIONS]);
    await client.query("DELETE FROM assistant_conversations WHERE updated_at < now()-interval '30 days'");
    await client.query('COMMIT');
    return {enabled:true,conversation_id:conversationId};
  }catch(e){await client.query('ROLLBACK');throw e;}
  finally{client.release();}
}
export async function deleteAssistantConversation(db:Pool,user:User,id:string){
  const result=await db.query('DELETE FROM assistant_conversations WHERE id=$1 AND user_id=$2 RETURNING id',[id,user.id]);
  if(!result.rowCount)throw new NotFoundException('Percakapan tidak ditemukan.');
  return {deleted:true};
}
