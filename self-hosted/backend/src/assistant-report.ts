import { ForbiddenException } from '@nestjs/common';
import type { Pool } from 'pg';
import type { User } from './security.js';
import { projectHealth, todayIso, type ProjectHealth } from './insights.js';
import { mayAct } from './menu-access.js';
import { workflowScope } from './project-workflow.js';

export const assistantReportKinds = ['all','active','completed','delayed','high_risk','no_progress','due_soon','no_report','project'] as const;
export type AssistantReportKind = typeof assistantReportKinds[number];
export type AssistantReportRow = {
  code:string;name:string;customer:string;status:string;rag:string;progress:number;
  end_date:string;days_overdue:number;high_risks:number|null;last_report:string|null;note:string;
};
export type AssistantReport = {
  kind:AssistantReportKind;title:string;description:string;generated_at:string;
  scope_count:number;count:number;summary:{active:number;completed:number;delayed:number;high_risk:number|null};
  columns:string[];rows:AssistantReportRow[];
  source:'authorized-project-database';disclaimer:string;
};
const validSchedule=(p:ProjectHealth)=>Date.parse(p.start_date)<Date.parse(p.end_date);
const active=(status:string)=>['active','aktif','in progress','ongoing'].includes(status.toLowerCase());
const complete=(status:string)=>['completed','complete','done','selesai'].includes(status.toLowerCase());
const titles:Record<AssistantReportKind,string>={
  all:'Daftar Seluruh Proyek',active:'Proyek Aktif',completed:'Proyek Selesai',
  delayed:'Proyek Terhambat dan Terlambat',high_risk:'Proyek dengan Risiko Tinggi',
  no_progress:'Proyek Aktif dengan Progres 0%',due_soon:'Proyek dengan Tenggat 30 Hari',
  no_report:'Proyek Aktif Tanpa Laporan Terbaru',project:'Detail Proyek',
};
const descriptions:Record<AssistantReportKind,string>={
  all:'Seluruh proyek dalam cakupan hak akses akun.',
  active:'Proyek berstatus aktif dalam cakupan hak akses akun.',
  completed:'Proyek berstatus selesai dalam cakupan hak akses akun.',
  delayed:'Proyek aktif dengan keterlambatan target atau indikator risiko RAG merah.',
  high_risk:'Proyek dengan risiko tinggi terbuka yang diizinkan untuk akun ini.',
  no_progress:'Proyek aktif dengan progres tercatat 0%; tidak otomatis berarti terlambat.',
  due_soon:'Proyek aktif yang mendekati tanggal target dalam 30 hari kalender.',
  no_report:'Proyek aktif yang belum memiliki tanggal laporan terbaru tercatat.',
  project:'Informasi proyek yang dipilih berdasarkan hak akses akun.',
};
export function selectAssistantReportRows(
  projects:ProjectHealth[],kind:AssistantReportKind,canReadRisk:boolean,canReadOperations=true,
):AssistantReportRow[] {
  if(kind==='high_risk'&&!canReadRisk)throw new ForbiddenException('Akses daftar risiko diperlukan.');
  if(kind==='no_report'&&!canReadOperations)throw new ForbiddenException('Akses laporan operasional diperlukan.');
  return projects.filter(p=>{
    if(kind==='active')return active(p.status);
    if(kind==='completed')return complete(p.status);
    if(kind==='delayed')return validSchedule(p)&&active(p.status)&&(p.days_late>0||(canReadRisk&&p.rag==='red'));
    if(kind==='high_risk')return p.risks.high>0;
    if(kind==='no_progress')return active(p.status)&&p.progress===0;
    if(kind==='due_soon')return validSchedule(p)&&active(p.status)&&p.days_to_end>=0&&p.days_to_end<=30;
    if(kind==='no_report')return active(p.status)&&!p.report_updated_at;
    return true;
  }).map(p=>{
    const overdue=validSchedule(p)&&active(p.status)?Math.max(0,p.days_late):0;
    const problems:string[]=[];
    if(!validSchedule(p))problems.push('Validasi periode kontrak sebelum menghitung keterlambatan');
    if(overdue)problems.push(`Lewat target ${overdue} hari`);
    if(canReadRisk&&p.risks.high)problems.push(`${p.risks.high} risiko tinggi terbuka`);
    if(active(p.status)&&p.progress===0)problems.push('Progres tercatat 0%');
    if(canReadOperations&&!p.report_updated_at)problems.push('Belum ada laporan terbaru tercatat');
    return {code:p.code,name:p.name,customer:p.customer,status:p.status,rag:canReadRisk?p.rag.toUpperCase():'-',
      progress:p.progress,end_date:p.end_date,days_overdue:overdue,
      high_risks:canReadRisk?p.risks.high:null,last_report:canReadOperations?p.report_updated_at:null,
      note:problems.join('; ')||'Tidak ada indikator khusus dalam data'};
  }).sort((a,b)=>b.days_overdue-a.days_overdue||a.code.localeCompare(b.code,'id'));
}

/** Always rebuild the export against the caller's server-authorized workflow IDs.
 * The browser never supplies project rows or a precomputed summary. */
export async function buildAssistantReport(db:Pool,user:User,kind:AssistantReportKind,code?:string):Promise<AssistantReport> {
  if(user.role!=='admin'&&(!user.access_group||!mayAct(user.access_group,'assistant','read')))
    throw new ForbiddenException('Akses Tanya Asisten tidak diizinkan.');
  const canReadRisk=user.role==='admin'||mayAct(user.access_group,'risks','read');
  const canReadOperations=user.role==='admin'||mayAct(user.access_group,'operations','read');
  if(kind==='high_risk'&&!canReadRisk)throw new ForbiddenException('Akses daftar risiko diperlukan.');
  if(kind==='no_report'&&!canReadOperations)throw new ForbiddenException('Akses laporan operasional diperlukan.');
  const ids=(await workflowScope(db,user)).projectIds;
  if(ids.length>5000)throw new ForbiddenException('Cakupan terlalu besar untuk ekspor interaktif.');
  let selected=ids;
  if(kind==='project'){
    if(!code||!/^C\d{3}-\d{9}$/.test(code))
      throw new ForbiddenException('Kode proyek tidak valid.');
    const {rows}=await db.query<{id:string}>(`SELECT id FROM projects
      WHERE id=ANY($1::uuid[]) AND upper(code)=$2 AND archived_at IS NULL`,[ids,code]);
    selected=rows.map(row=>row.id);
  }
  const projects=await projectHealth(db,selected);
  const rows=selectAssistantReportRows(projects,kind,canReadRisk,canReadOperations);
  const activeCount=projects.filter(p=>active(p.status)).length;
  const completedCount=projects.filter(p=>complete(p.status)).length;
  const delayedCount=projects.filter(p=>validSchedule(p)&&active(p.status)&&(p.days_late>0||(canReadRisk&&p.rag==='red'))).length;
  const highRisk=canReadRisk?projects.filter(p=>p.risks.high>0).length:null;
  return {kind,title:titles[kind],description:descriptions[kind],generated_at:todayIso(),
    scope_count:ids.length,count:rows.length,
    summary:{active:activeCount,completed:completedCount,delayed:delayedCount,high_risk:highRisk},
    columns:['Kode Proyek','Nama Proyek','Pelanggan','Status','RAG','Progres (%)','Target','Terlambat (hari)','Risiko Tinggi','Laporan Terakhir','Catatan'],
    rows,source:'authorized-project-database',
    disclaimer:'Laporan berdasarkan data operasional yang tersedia saat ekspor dan cakupan izin pengguna. Tidak membuktikan penyebab keterlambatan atau rencana pemulihan. Data keuangan tidak disertakan.'};
}
