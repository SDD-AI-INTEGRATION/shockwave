import type {Pool} from 'pg';
import {projectPmLabel,projectPmUnitJoins} from './project-pm-unit.js';

export type AssistantManagerProject = {
  id:string;code:string;name:string;status:string;pm_name:string|null;
};
export type PublishedManagerRow = {
  project_code:string;name:string|null;status:string|null;pm_name:string|null;
  source_pm_name?:string|null;
  project_id:string|null;link_state:'linked'|'unlinked'|'unavailable'|'out_of_scope'|'current_only';
};
export type PublishedManagerSummary = {
  rows:PublishedManagerRow[];ambiguous:string[];total:number;
  linked:number;unlinked:number;unavailable:number;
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
/** A relative reference such as "PM lain" has no stable identity. Ask for a
 * manager name instead of sending the request to an LLM's sampled context. */
export function needsManagerClarification(question:string):boolean {
  if(question.length>2000)return false;
  const tokens=words(question);
  if(!tokens.some(v=>['proyek','project','projek'].includes(v))||
     !tokens.some(v=>['berapa','jumlah','banyak','daftar','mana'].includes(v))||
     !tokens.some(v=>['lain','lainnya'].includes(v)))return false;
  return tokens.some((v,i)=>v==='pm'&&['lain','lainnya'].includes(tokens[i+1]))||
    tokens.some((v,i)=>v==='project'&&tokens[i+1]==='manager'&&['lain','lainnya'].includes(tokens[i+2]))||
    tokens.some((v,i)=>v==='manajer'&&tokens[i+1]==='proyek'&&['lain','lainnya'].includes(tokens[i+2]));
}
export const ambiguousManagerReply='Sebutkan nama Project Manager yang ingin dihitung atau dibandingkan. Jika ingin rekap seluruh PM, tanyakan secara eksplisit; saya tidak akan menghitung dari sampel 16 proyek.';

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

/** Reconcile PM counts to the same published workbook rows visible to Superadmin.
 * Unlinked rows are reportable as snapshot records, NEVER as accessible operational projects.
 * Linked records outside the current workflow scope are excluded.
 */
export function summarizePublishedManagerRows(rows:PublishedManagerRow[],requested:string):PublishedManagerSummary {
  const eligible=rows.filter(row=>row.link_state!=='out_of_scope');
  const names=[...new Set(eligible.map(row=>row.pm_name).filter((name):name is string=>Boolean(name)))];
  const matching=names.filter(name=>aliasMatch(requested,name));
  const fullNames=[...new Set(matching.filter(name=>words(name).every(word=>word.length>1)))];
  if(fullNames.length>1)return {rows:[],ambiguous:fullNames.sort(),total:0,linked:0,unlinked:0,unavailable:0};
  const unique=new Map<string,PublishedManagerRow>();
  for(const row of eligible){
    const code=row.project_code.trim().toUpperCase();
    if(!code||!row.pm_name||!matching.includes(row.pm_name))continue;
    if(!unique.has(code))unique.set(code,row);
  }
  const selected=[...unique.values()];
  return {rows:selected,ambiguous:[],total:selected.length,
    linked:selected.filter(row=>row.link_state==='linked').length,
    unlinked:selected.filter(row=>row.link_state==='unlinked').length,
    unavailable:selected.filter(row=>row.link_state==='unavailable').length};
}
/** Query is re-scoped from server ACL. Never rely on the 16-project GPT context. */
export async function summarizeProjectsByManager(
  db:Pool,allowedIds:string[],requested:string,includePublishedSnapshot=false,
) {
  if(!allowedIds.length&&!includePublishedSnapshot)
    return {answer:'Tidak ada proyek yang tersedia dalam cakupan akses Anda.',sources:[],total:0};
  // Dashboard refreshes a linked row with the operational PM label.
  // Do not prefer the historical workbook PM here: that would count P228
  // differently in the numerator and the diagnostic operational subtotal.
  const {rows}=await db.query<AssistantManagerProject>(`SELECT p.id,p.code,p.name,p.status,
    ${projectPmLabel} AS pm_name
    FROM projects p
    ${projectPmUnitJoins}
    WHERE p.id=ANY($1::uuid[]) AND p.archived_at IS NULL
    ORDER BY p.code`,[allowedIds]);
  const selected=selectProjectsByManager(rows,requested);
  if(selected.ambiguous.length)return {
    answer:`Nama "${requested}" cocok dengan beberapa Project Manager: ${selected.ambiguous.join(', ')}. Mohon gunakan nama lengkap agar tidak terjadi salah hitung.`,
    sources:[],total:0,
  };
  const operationalCount=selected.rows.length;
  if(includePublishedSnapshot){
    // Reproduce active-dashboard PM presentation: linked workbook rows use
    // operational PM metadata, and current workflow projects absent from the
    // published workbook are shown as native dashboard rows.
    const {rows:snapshotRows}=await db.query<PublishedManagerRow>(`WITH report AS (
      SELECT CASE WHEN p.id IS NOT NULL AND p.archived_at IS NULL THEN p.code
          ELSE r.project_code END AS project_code,
        CASE WHEN p.id IS NOT NULL AND p.archived_at IS NULL THEN p.name
          ELSE r.source_values->>2 END AS name,
        CASE WHEN p.id IS NOT NULL AND p.archived_at IS NULL THEN p.status
          ELSE r.source_values->>24 END AS status,
        r.source_values->>28 AS source_pm_name,
        CASE WHEN p.id IS NOT NULL AND p.archived_at IS NULL THEN ${projectPmLabel}
          ELSE r.source_values->>28 END AS pm_name,
        r.project_id,
        CASE
          WHEN r.project_id IS NULL THEN 'unlinked'
          WHEN p.id IS NULL OR p.archived_at IS NOT NULL THEN 'unavailable'
          WHEN p.id=ANY($1::uuid[]) THEN 'linked'
          ELSE 'out_of_scope'
        END AS link_state
      FROM portfolio_active_publication a
      JOIN portfolio_snapshot_rows r ON r.snapshot_id=a.snapshot_id
      LEFT JOIN projects p ON p.id=r.project_id
      ${projectPmUnitJoins}
      WHERE a.singleton
    ), native AS (
      SELECT p.code AS project_code,p.name,p.status,
        NULL::text AS source_pm_name,
        ${projectPmLabel} AS pm_name,p.id AS project_id,
        'current_only'::text AS link_state
      FROM projects p
      ${projectPmUnitJoins}
      WHERE p.id=ANY($1::uuid[]) AND p.archived_at IS NULL
      AND NOT EXISTS (SELECT 1 FROM report r WHERE r.project_id=p.id)
    ) SELECT * FROM report UNION ALL SELECT * FROM native ORDER BY project_code`,[allowedIds]);
    if(snapshotRows.length){
      const published=summarizePublishedManagerRows(snapshotRows,requested);
      if(published.ambiguous.length)return {
        answer:`Nama "${requested}" cocok dengan beberapa PM di snapshot: ${published.ambiguous.join(', ')}. Gunakan nama lengkap.`,
        sources:[],total:0,
      };
      const label=published.rows[0]?.pm_name??selected.rows[0]?.pm_name??requested;
      const rawSnapshotCount=snapshotRows.filter(row=>row.link_state!=='current_only'&&row.link_state!=='out_of_scope'&&row.source_pm_name&&aliasMatch(requested,row.source_pm_name)).length;
      const nativeCount=published.rows.filter(row=>row.link_state==='current_only').length;
      const changedPm=published.rows.filter(row=>row.link_state==='linked'&&
        (row.source_pm_name?words(row.source_pm_name).join(' '):'')!==(row.pm_name?words(row.pm_name).join(' '):''));
      const list=published.rows.slice(0,50).map((row,i)=>{
        const state=row.link_state==='linked'?'terhubung ke proyek':
          row.link_state==='unlinked'?'BELUM TERHUBUNG ke proyek':
          row.link_state==='current_only'?'proyek operasional belum ada di snapshot':
          'proyek tidak tersedia/diarsipkan';
        return `${i+1}. ${row.project_code} — ${row.name??'Nama belum tercatat'} (${state})`;
      }).join('\n');
      const tail=published.total>50?`\nDitampilkan 50 dari ${published.total} baris.`:'';
      const mismatchDetails=changedPm.slice(0,10).map(row=>
        `- ${row.project_code}: PM workbook = "${row.source_pm_name||'Belum diisi'}"; PM operasional = "${row.pm_name||'Belum diisi'}"`).join('\n');
      const warning=published.unlinked||published.unavailable||nativeCount||changedPm.length||
        published.total!==operationalCount?
          `\nRekonsiliasi: ${published.unlinked} baris belum terhubung, ${published.unavailable} proyek tidak tersedia/diarsipkan, ${nativeCount} proyek operasional tambahan. Total proyek operasional berdasarkan PM efektif: ${operationalCount}. Ada ${changedPm.length} label PM yang berbeda antara workbook dan data operasional.${mismatchDetails?'\n'+mismatchDetails:''}${changedPm.length>10?'\nDitampilkan 10 dari '+changedPm.length+' perbedaan.':''}\nPeriksa apakah penugasan PM tersebut benar; perubahan ini tidak memperbarui data master atau workbook.`:'';
      const answer=`Tampilan portofolio aktif memuat ${published.total} proyek/baris untuk Project Manager ${label} (PM dari workbook mentah: ${rawSnapshotCount} baris); ${published.linked} terhubung ke proyek dan ${nativeCount} merupakan proyek operasional tambahan.\n${list||'Tidak ada baris yang cocok.'}${tail}${warning}\nSumber: data dashboard portofolio aktif (PM operasional mengesampingkan PM workbook pada proyek terhubung), dibatasi RBAC; bukan sampel GPT.`;
      const allowed=new Set(allowedIds);
      return {answer,sources:published.rows.slice(0,50)
        .filter(row=>(row.link_state==='linked'||row.link_state==='current_only')&&row.project_id&&allowed.has(row.project_id))
        .map(row=>row.project_code),total:published.total};
    }
  }
  if(!operationalCount)return {answer:`Tidak ditemukan proyek dengan Project Manager "${requested}" dalam cakupan akses Anda. Periksa mapping PM pada data master dan penugasan proyek.`,sources:[],total:0};
  const preview=selected.rows.slice(0,50);
  const names=[...new Set(preview.map(p=>p.pm_name).filter(Boolean))];
  const heading=`Ada ${operationalCount} proyek dengan Project Manager ${names.join(' / ')} dalam cakupan akses Anda:`;
  const details=preview.map((p,i)=>`${i+1}. ${p.code} — ${p.name} (${p.status})`).join('\n');
  const tail=operationalCount>preview.length?`\nDitampilkan ${preview.length} dari ${operationalCount} proyek. Gunakan ekspor untuk seluruh daftar.`:'';
  return {answer:`${heading}\n${details}${tail}\nSumber: kolom PM snapshot portofolio terpublikasi (fallback master PM), dibatasi RBAC; bukan sampel GPT.`,sources:preview.map(p=>p.code),total:operationalCount};
}
