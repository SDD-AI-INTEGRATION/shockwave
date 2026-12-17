import type {Pool} from 'pg';
import {projectPmLabel,projectPmUnitJoins} from './project-pm-unit.js';

export type AssistantManagerProject = {
  id:string;code:string;name:string;status:string;pm_name:string|null;
};
const words=(value:string)=>value.normalize('NFKC')
  .toLocaleLowerCase('id-ID').replace(/[^\p{L}\p{N}]+/gu,' ').trim().split(/\s+/).filter(Boolean);

/** Recognize explicit PM project-list/count requests only. */
export function requestedProjectManager(question:string):string|null {
  if(!/\b(?:proyek|project|projek)\b/i.test(question)||
     !/\b(?:project\s*manager|manajer\s*proyek|pm)\b/i.test(question)||
     !/\b(?:berapa|jumlah|banyak|daftar|list|mana|ditangani|dipegang|pegang)\b/i.test(question))
    return null;
  const m=/(?:project\s*manager|manajer\s*proyek|pm)(?:\s*[- ]?\s*nya)?\s*(?::|adalah|bernama|=)?\s+(.+)$/i.exec(question);
  if(!m)return null;
  const requested=m[1].replace(/[?!.\s]+$/g,'').replace(/\s+(?:sekarang|saat ini|di shockwave)$/i,'').trim();
  return requested&&requested.length<=100&&words(requested).length>=2?requested:null;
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
