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
export const projectDataHeaders=(year:number)=>projectDataColumns.map((label,index)=>index===10?'Kontrak porsi '+year:label);
export const projectDataMoneyUnit=1_000_000;
export function workbookAmount(source:SourceProject,index:number){
  const value=source.values[index];
  return typeof value==='number'?value*projectDataMoneyUnit:null;
}
export const projectCode=(value:unknown)=>normalizedProjectName(sourceText(value));
export const sourceText=(value:unknown)=>value==null?'':String(value);
const key=(value:unknown)=>normalizedProjectName(sourceText(value));
export const protectedProject=(p:Pick<Project,'id'|'detail'>)=>p.id==='P009'||key(p.detail.name)==='shockwave pmo';
