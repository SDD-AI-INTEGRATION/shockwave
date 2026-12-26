import {BadRequestException,ConflictException} from '@nestjs/common';
import type {PoolClient} from 'pg';

export type NumberKind='assignment'|'risk'|'mom'|'lesson-learned';
export type NumberFields={numberMode?:string;number?:string};
const roman=['I','II','III','IV','V','VI','VII','VIII','IX','X','XI','XII'];
// Same normalization as migration 037. The hash permits legacy long labels
// without index length failures; a collision conservatively denies issuance.
const key="encode(pg_catalog.sha256(pg_catalog.convert_to(lower(regexp_replace($2,'^[[:space:]]+|[[:space:]]+$','','g')),'UTF8')),'hex')";

export function validateNumberMode(fields:NumberFields){
  if(fields.numberMode!==undefined&&fields.numberMode!=='Otomatis'&&fields.numberMode!=='Manual')
    throw new BadRequestException('Mode nomor dokumen tidak valid.');
}
export function manualNumber(value:string|undefined,required=true){
  const number=(value??'').trim();
  // Control characters make a printed/archive number ambiguous.
  if((required&&!number)||number.length>160||[...number].some(c=>c.charCodeAt(0)<32||c.charCodeAt(0)===127))
    throw new BadRequestException('Masukkan nomor dokumen yang valid (maksimal 160 karakter).');
  return number;
}

/** Atomic unique reservation (per kind), committed with the publication. */
export async function reserveDocumentNumber(client:PoolClient,kind:NumberKind,number:string,id:string,keepLegacy=false){
  const result=await client.query(`INSERT INTO document_number_reservations(kind,number_key,number,document_id)
    VALUES($1,${key},$2,$3) ON CONFLICT DO NOTHING`,[kind,number,id]);
  if(result.rowCount)return true;
  if(keepLegacy){
    const found=await client.query(`SELECT 1 FROM document_number_reservations WHERE kind=$1 AND number_key=${key} AND document_id=$3`,[kind,number,id]);
    return Boolean(found.rowCount);
  }
  return false;
}
export async function requireDocumentNumber(client:PoolClient,kind:NumberKind,number:string,id:string,keepLegacy=false){
  if(!await reserveDocumentNumber(client,kind,number,id,keepLegacy))
    throw new ConflictException('Nomor dokumen sudah digunakan.');
  return number;
}
async function nextSequence(client:PoolClient,kind:'mom'|'lesson-learned',scope:string){
  const {rows:[row]}=await client.query(`INSERT INTO document_number_sequences(kind,scope,last_number) VALUES($1,$2,1)
    ON CONFLICT(kind,scope) DO UPDATE SET last_number=document_number_sequences.last_number+1 RETURNING last_number`,[kind,scope]);
  return String(row.last_number);
}
export async function autoMomNumber(client:PoolClient,id:string,date:string,division:string|undefined){
  const [year,month,day]=date.split('-');
  const base='NTLN/'+day+month+year.slice(2)+'/'+(division?.trim()||'PMO').toUpperCase()+'/'+year;
  // Keep the previous format for the first number of a day/division;
  // suffix additional meetings deterministically instead of issuing duplicates.
  for(;;){
    const seq=await nextSequence(client,'mom',base.toLowerCase());
    const number=manualNumber(seq==='1'?base:base+'/'+seq.padStart(3,'0'));
    if(await reserveDocumentNumber(client,'mom',number,id))return number;
  }
}
export async function autoLessonNumber(client:PoolClient,id:string,date:string){
  const [year,month]=date.split('-');
  for(;;){
    const seq=await nextSequence(client,'lesson-learned',year);
    const number=seq.padStart(3,'0')+'/LL/PMO-SDD/'+roman[Number(month)-1]+'/'+year;
    if(await reserveDocumentNumber(client,'lesson-learned',number,id))return number;
  }
}
