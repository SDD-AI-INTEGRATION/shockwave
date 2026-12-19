import type {Pool} from 'pg';
import {projectPmLabel,projectPmUnitJoins} from './project-pm-unit.js';

export type AssistantManagerProject = {
  id:string;code:string;name:string;status:string;pm_name:string|null;
};
/** Normalize and tokenize without a backtracking regular expression. */
function words(value:string):string[] {
  const tokens:string[]=[];
  let token='';
  for(const char of value.normalize('NFKC').toLocaleLowerCase('id-ID')){
    if(/[\p{L}\p{N}]/u.test(char))token+=char;
    else if(token){tokens.push(token);token='';}
  }
  if(token)tokens.push(token);
  return tokens;
}
function collapseWhitespace(value:string):string {
  let output='',separated=false;
  for(const char of value){
    if(/\s/u.test(char)){
      if(!separated){output+=' ';separated=true;}
    }else{output+=char;separated=false;}
  }
  return output.trim();
}
function wordBoundary(value:string,index:number):boolean {
  return index<0||index>=value.length||!/[\p{L}\p{N}]/u.test(value[index]);
}
function findPmNameStart(value:string):number {
  const normalized=value.toLocaleLowerCase('id-ID');
  for(const marker of ['project manager','manajer proyek','pm']){
    let index=normalized.indexOf(marker);
    while(index>=0){
      const end=index+marker.length;
      if(wordBoundary(normalized,index-1)&&wordBoundary(normalized,end))return end;
      index=normalized.indexOf(marker,index+1);
    }
  }
  return -1;
}
function removeTrailingPunctuation(value:string):string {
  let end=value.length;
  while(end>0&&('?.!'.includes(value[end-1])||/\s/u.test(value[end-1])))end--;
  return value.slice(0,end);
}
function removePrefixWord(value:string,prefix:string):string|null {
  const lower=value.toLocaleLowerCase('id-ID');
  return lower.startsWith(prefix)&&wordBoundary(lower,prefix.length)
    ? value.slice(prefix.length).trimStart():null;
}
/** Recognize explicit Project Manager project-list/count requests without ReDoS. */
export function requestedProjectManager(question:string):string|null {
  if(question.length>2000)return null;
  const normalized=collapseWhitespace(question);
  if(!/\b(?:proyek|project|projek)\b/i.test(normalized)||
     !/\b(?:berapa|jumlah|banyak|daftar|list|mana|ditangani|dipegang|pegang)\b/i.test(normalized))
    return null;
  const start=findPmNameStart(normalized);
  if(start<0)return null;
  let rest=normalized.slice(start).trimStart();
  const suffix=removePrefixWord(rest,'-nya')??removePrefixWord(rest,'nya');
  if(suffix!==null)rest=suffix;
  if(rest.startsWith(':')||rest.startsWith('='))rest=rest.slice(1).trimStart();
  rest=removePrefixWord(rest,'adalah')??removePrefixWord(rest,'bernama')??rest;
  rest=removeTrailingPunctuation(rest);
  for(const trailer of [' sekarang',' saat ini',' di shockwave']){
    if(rest.toLocaleLowerCase('id-ID').endsWith(trailer))
      rest=removeTrailingPunctuation(rest.slice(0,-trailer.length));
  }
  return rest.length>0&&rest.length<=100&&words(rest).length>=2?rest:null;
}
function aliasMatch(query:string,label:string):boolean {
  const q=words(query),p=words(label);
  if(q.length!==p.length)return false;
  return q.every((segment,i)=>segment===p[i]||
    (segment.length===1&&p[i]?.startsWith(segment))||
    (p[i]?.length===1&&segment.startsWith(p[i])));
}
/** Never collapse two distinct full names that share the same initials. */
export function selectProjectsByManager(projects:AssistantManagerProject[],requested:string):
  {rows:AssistantManagerProject[];ambiguous:string[]} {
  const matching=[...new Set(projects.map(p=>p.pm_name).filter((v):v is string=>Boolean(v)))].filter(name=>aliasMatch(requested,name));
  const fullNames=[...new Set(matching.filter(name=>words(name).every(w=>w.length>1)))];
  if(fullNames.length>1)return {rows:[],ambiguous:fullNames.sort()};
  return {rows:projects.filter(p=>p.pm_name&&matching.includes(p.pm_name)),ambiguous:[]};
}

/** Query is re-scoped from server ACL. Never rely on the 16-project GPT context. */
export async function summarizeProjectsByManager(db:Pool,allowedIds:string[],requested:string) {
  if(!allowedIds.length)return {answer:'Tidak ada proyek yang tersedia dalam cakupan akses Anda.',sources:[],total:0};
  const {rows}=await db.query<AssistantManagerProject>(`SELECT p.id,p.code,p.name,p.status,
    coalesce(nullif(btrim(published.snapshot_pm),''), ${projectPmLabel}) AS pm_name
    FROM projects p
    ${projectPmUnitJoins}
    LEFT JOIN LATERAL (
      SELECT r.source_values->>28 AS snapshot_pm
      FROM portfolio_active_publication a
      JOIN portfolio_snapshot_rows r ON r.snapshot_id=a.snapshot_id
      WHERE a.singleton AND r.project_id=p.id
      ORDER BY r.source_row LIMIT 1
    ) published ON true
    WHERE p.id=ANY($1::uuid[]) AND p.archived_at IS NULL
    ORDER BY p.code`,[allowedIds]);
  const selected=selectProjectsByManager(rows,requested);
  if(selected.ambiguous.length)return {
    answer:`Nama "${requested}" cocok dengan beberapa Project Manager: ${selected.ambiguous.join(', ')}. Mohon gunakan nama lengkap agar tidak terjadi salah hitung.`,
    sources:[],total:0,
  };
  const count=selected.rows.length;
  if(!count)return {answer:`Tidak ditemukan proyek dengan Project Manager "${requested}" dalam cakupan akses Anda. Periksa mapping PM pada data master dan penugasan proyek.`,sources:[],total:0};
  const preview=selected.rows.slice(0,50);
  const names=[...new Set(preview.map(p=>p.pm_name).filter(Boolean))];
  const heading=`Ada ${count} proyek dengan Project Manager ${names.join(' / ')} dalam cakupan akses Anda:`;
  const details=preview.map((p,i)=>`${i+1}. ${p.code} — ${p.name} (${p.status})`).join('\n');
  const tail=count>preview.length?`\nDitampilkan ${preview.length} dari ${count} proyek. Gunakan ekspor untuk seluruh daftar.`:'';
  return {answer:`${heading}\n${details}${tail}\nSumber: kolom PM snapshot portofolio terpublikasi (fallback master PM), dibatasi RBAC; bukan sampel GPT.`,sources:preview.map(p=>p.code),total:count};
}
