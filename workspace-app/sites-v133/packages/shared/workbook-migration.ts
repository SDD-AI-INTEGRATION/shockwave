import { rupiahPerMillion } from './money';
import type { Project } from './domain';
import { normalizedProjectName } from './workspace-admin';

export type SourceProject={row:number;year?:number;values:(string|number|boolean|null)[];issues:string[]};

export const sourceColumns=[
  'No.','No project','Nama project','Alias','Customer','Divisi','Pilar','Sub pilar',
  'Perode awal','Perode akhir','Kontrak porsi 2026','Realisasi revenue',
  'Jan','Feb','Mar','Apr','Mei','Jun','Jul','Agu','Sep','Okt','Nov','Des',
  'Status proyek','Status penagihan','Kelengkapan dokumen','Sales','PM','Department','Conclusion','Keterangan Minggu Lalu','Keterangan Saat Ini',
] as const;
export const projectDataSheet='Data proyek';
export const projectDataColumns=[...sourceColumns.slice(0,28),'Pm',...sourceColumns.slice(29,31),'Keterangan'];
export const weeklyNoteColumns=sourceColumns.slice(-2);
export const contractNotesColumn='Catatan SPK / PKS';
export const projectDataHeaders=(year:number,weekly=false)=>(weekly?[...projectDataColumns.slice(0,-1),...weeklyNoteColumns]:projectDataColumns)
  .map((label,index)=>index===10?'Kontrak porsi '+year:label);
export function projectWeeklyNotes(project?:Pick<Project,'weeklyNotes'|'migrationSource'>){
  if(project?.weeklyNotes)return project.weeklyNotes;
  const values=project?.migrationSource?.values??[];
  const clean=(value:unknown)=>sourceText(value).trim().replace(/^[—–-]$/,'');
  return values.length>projectDataColumns.length
    ?{lastWeek:clean(values[31]),currentWeek:clean(values[32])}
    :{lastWeek:'',currentWeek:clean(values[31])};
}
export const projectDataMoneyUnit=rupiahPerMillion;
export function workbookAmount(source:SourceProject,index:number){
  const value=source.values[index];
  return typeof value==='number'?value*projectDataMoneyUnit:null;
}
export const projectCode=(value:unknown)=>normalizedProjectName(sourceText(value));
export const sourceText=(value:unknown)=>value==null?'':String(value);
const key=(value:unknown)=>normalizedProjectName(sourceText(value));
export const protectedProject=(p:Pick<Project,'id'|'detail'>)=>p.id==='P009'||key(p.detail.name)==='shockwave pmo';
