import { downloadFile, excel, word } from './download';
import type { DownloadFormat } from './download-menu';

export const assistantReportOptions=[
  {value:'all',label:'Seluruh proyek'},
  {value:'active',label:'Proyek aktif'},
  {value:'completed',label:'Proyek selesai'},
  {value:'delayed',label:'Proyek terhambat / terlambat'},
  {value:'high_risk',label:'Risiko tinggi'},
  {value:'no_progress',label:'Progres 0%'},
  {value:'due_soon',label:'Tenggat 30 hari'},
  {value:'no_report',label:'Tanpa laporan terbaru'},
  {value:'project',label:'Proyek spesifik'},
] as const;
export type AssistantReportKind=typeof assistantReportOptions[number]['value'];
export type AssistantReportRow={
  code:string;name:string;customer:string;status:string;rag:string;progress:number;
  end_date:string;days_overdue:number;high_risks:number|null;last_report:string|null;note:string;
};
export type AssistantReport={
  kind:AssistantReportKind;title:string;description:string;generated_at:string;
  scope_count:number;count:number;
  summary:{active:number;completed:number;delayed:number;high_risk:number|null};
  columns:string[];rows:AssistantReportRow[];
  source:'authorized-project-database';disclaimer:string;
};
const formatOf=(text:string):DownloadFormat|null=>{
  if(/\bpdf\b/i.test(text))return 'PDF';
  if(/\b(excel|xlsx)\b/i.test(text))return 'Excel';
  if(/\b(word|docx)\b/i.test(text))return 'Word';
  return null;
};
export function assistantReportKind(text:string):AssistantReportKind|null {
  const q=text.toLowerCase();
  // Document workflows (MOM, BAST and similar) already have dedicated
  // exporters. Mentioning "proyek" and "Word" must never hijack them.
  if(/\b(notulen|mom|bast|berita acara|surat|proposal|invoice|kontrak|lampiran)\b/i.test(q))return null;
  if(!/\b(proyek|project|projek|portofolio|portfolio)\b/i.test(q))return null;
  if(/terhambat|terlambat|overdue|melewati target|delay|telat/.test(q))return 'delayed';
  if(/risiko tinggi|high.risk/.test(q))return 'high_risk';
  if(/0\s*%|tanpa progres|belum progres|nol persen/.test(q))return 'no_progress';
  if(/30\s*hari|jatuh tempo|mendekati target/.test(q))return 'due_soon';
  if(/tanpa laporan|belum (ada )?laporan mingguan/.test(q))return 'no_report';
  if(/selesai|completed/.test(q))return 'completed';
  if(/aktif|berjalan/.test(q))return 'active';
  if(/\bC\d{3}-\d{9}\b/i.test(text))return 'project';
  // "Proyek" alone is not an exportable report case; require explicit
  // portfolio scope to avoid stealing unrelated document requests.
  if(/\b(portofolio|portfolio)\b/i.test(q)||
      /\b(semua|seluruh|daftar|rekap|ringkasan|laporan|total)\b.{0,90}\b(proyek|project|projek)\b/i.test(q)||
      /\b(proyek|project|projek)\b.{0,90}\b(semua|seluruh)\b/i.test(q)||
      /^\s*(?:ekspor|export|unduh|download)\s+(?:data\s+)?(?:proyek|project|projek)\s*$/i.test(q))
    return 'all';
  return null;
}
export function exportRequest(text:string,precedingUserPrompts:string[]=[]):
  {kind:AssistantReportKind;format:DownloadFormat;code?:string}|null {
  const format=formatOf(text);
  if(!format)return null;
  const asking=/\b(buatkan|buat|ekspor|export|unduh|download|hasilkan|siapkan|file|laporan|ringkasan|mana)\b/i.test(text);
  if(!asking)return null;
  let subject=text;
  if(!assistantReportKind(text)){
    subject=precedingUserPrompts.slice().reverse().find(prompt=>assistantReportKind(prompt))||'';
  }
  const kind=assistantReportKind(subject);
  if(!kind)return null;
  const code=kind==='project'?subject.match(/\bC\d{3}-\d{9}\b/i)?.[0]?.toUpperCase():undefined;
  return {kind,format,code};
}
const clean=(text:string)=>text.replace(/\s+/g,' ').trim();
export async function fetchAssistantReport(kind:AssistantReportKind,code?:string):Promise<AssistantReport> {
  if(kind==='project'&&!code)throw new Error('Pilih proyek dengan kode yang jelas untuk ekspor.');
  const query=new URLSearchParams({kind});
  if(code)query.set('code',code);
  const response=await fetch('/api/assistant/report?'+query,{
    method:'GET',credentials:'same-origin',headers:{'Accept':'application/json'},
  });
  if(response.status===401)window.dispatchEvent(new Event('shockwave-session-expired'));
  if(!response.ok)throw new Error(response.status===403
    ? 'Hak akses tidak mengizinkan ekspor laporan ini.'
    : 'Laporan tidak dapat disiapkan (HTTP '+response.status+').');
  const report=await response.json() as AssistantReport;
  if(report.source!=='authorized-project-database'||report.kind!==kind||!Array.isArray(report.rows))
    throw new Error('Format laporan dari server tidak valid.');
  return report;
}
const dataRow=(r:AssistantReportRow)=>([
  r.code,r.name,r.customer,r.status,r.rag,r.progress,r.end_date,r.days_overdue,
  r.high_risks??'Tidak tersedia',r.last_report||'Belum ada',r.note,
] as (string|number)[]);
function reportDescription(report:AssistantReport):string[] {
  return [
    report.description,
    'Tanggal data: '+report.generated_at+' (WIB).',
    'Cakupan hak akses: '+report.scope_count+' proyek. Proyek sesuai kriteria: '+report.count+'.',
    'Proyek aktif: '+report.summary.active+'; selesai: '+report.summary.completed+
      '; terhambat: '+report.summary.delayed+
      '; proyek dengan risiko tinggi: '+(report.summary.high_risk??'tidak tersedia untuk role ini')+'.',
    'Sumber: data operasional proyek yang dapat diakses pengguna (PostgreSQL).',
    report.disclaimer,
  ];
}
async function pdfReport(report:AssistantReport,name:string){
  const {jsPDF}=await import('jspdf');
  const doc=new jsPDF({orientation:'landscape',unit:'pt',format:'a4'});
  const width=doc.internal.pageSize.getWidth();
  const height=doc.internal.pageSize.getHeight();
  const margin=37;
  let y=45;
  const bottom=height-40;
  let page=1;
  const printHeader=()=>{
    doc.setTextColor(30,48,78);doc.setFont('helvetica','bold');doc.setFontSize(15);
    doc.text(report.title,margin,45);
    doc.setFont('helvetica','normal');doc.setFontSize(9);doc.setTextColor(64,77,93);
    doc.text('Shockwave PMO | '+report.generated_at+' WIB | Cakupan '+report.scope_count+' proyek',margin,64);
    y=83;
  };
  const newPage=()=>{doc.addPage();page++;printHeader();};
  const line=(value:string,size=8,bold=false)=>{
    doc.setFont('helvetica',bold?'bold':'normal');doc.setFontSize(size);
    const lines=doc.splitTextToSize(value,width-2*margin) as string[];
    const h=Math.max(13,size*1.5)*lines.length;
    if(y+h>bottom)newPage();
    doc.text(lines,margin,y);y+=h+2;
  };
  printHeader();
  for(const summary of reportDescription(report))line(summary,9);
  y+=8;
  if(y+38>bottom)newPage();
  doc.setDrawColor(204,214,226);doc.line(margin,y-4,width-margin,y-4);
  for(const [i,row] of report.rows.entries()){
    const label=`${i+1}. ${row.code} - ${clean(row.name)} | ${row.status.toUpperCase()} | ${row.rag} | ${row.progress}% | Target: ${row.end_date} | Terlambat: ${row.days_overdue} hari`;
    line(label,8,true);
    line('     '+clean(row.note),8);
  }
  if(!report.rows.length)line('Tidak ada proyek yang memenuhi kriteria dalam cakupan akses akun.',9);
  const pageCount=doc.getNumberOfPages();
  for(let p=1;p<=pageCount;p++){
    doc.setPage(p);doc.setFont('helvetica','normal');doc.setFontSize(8);doc.setTextColor(110,120,136);
    doc.text('Sumber: Shockwave PMO | Laporan berdasarkan izin akun',margin,height-20);
    doc.text(`${p} / ${pageCount}`,width-margin,height-20,{align:'right'});
  }
  downloadFile(doc.output('blob'),name+'.pdf');
}
export async function downloadAssistantReport(
  kind:AssistantReportKind,format:DownloadFormat,code?:string,
):Promise<AssistantReport> {
  const report=await fetchAssistantReport(kind,code);
  const name='Shockwave-'+kind+(code?'-'+code:'')+'-'+report.generated_at;
  const summary=reportDescription(report);
  if(format==='PDF')await pdfReport(report,name);
  else if(format==='Excel'){
    const rows=[report.columns,...report.rows.map(dataRow)];
    await excel(name,report.title.slice(0,31),rows);
  }else{
    const lines=[
      ...summary,
      '## Daftar proyek',
      ...report.rows.map((r,i)=>`${i+1}. ${r.code} - ${r.name}\nStatus: ${r.status}; RAG: ${r.rag}; progres ${r.progress}%; target ${r.end_date}; terlambat ${r.days_overdue} hari.\n${r.note}`),
    ];
    if(!report.rows.length)lines.push('Tidak ada proyek yang memenuhi kriteria.');
    await word(name,report.title,lines);
  }
  return report;
}
