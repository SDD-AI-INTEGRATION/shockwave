import {resolvePillar,type Department,type Pillar,type PmUnit} from './domain';

export const sourceColumns=[
  'No.','No project','Nama project','Alias','Customer','Divisi','Pilar','Sub pilar',
  'Perode awal','Perode akhir','Kontrak porsi 2026','Realisasi revenue',
  'Jan','Feb','Mar','Apr','Mei','Jun','Jul','Agu','Sep','Okt','Nov','Des',
  'Status proyek','Status penagihan','Kelengkapan dokumen','Sales','PM','Department','Conclusion','Keterangan Minggu Lalu','Keterangan Saat Ini',
] as const;
export const projectDataSheet='Data proyek';
export const projectDataColumns=[...sourceColumns.slice(0,28),'Pm',...sourceColumns.slice(29,31),'Keterangan'];
export const projectDataHeaders=(year:number,weekly=false,contractNotes=false)=>
  (weekly?[...projectDataColumns.slice(0,-1),...sourceColumns.slice(-2),...(contractNotes?['Catatan SPK / PKS']:[])]:projectDataColumns)
    .map((label,index)=>index===10?'Kontrak porsi '+year:label);
// Monitoring workbooks keep the historical row positions and append explicit Risk.
export const monitoringProjectHeaders=(year:number)=>[
  'No.','No project','Project Desc','Alias','Cust.','Div.','Pilar','Sub pilar','Periode awal','Periode akhir',
  'Kont porsi '+year,'Real. Rev '+year,'Jan','Feb','Mar','Apr','Mei','Jun','Jul','Agu','Sep','Okt','Nov','Des',
  'Stat. Proyek','Stat. Penagihan','Dok.','Sales','PM','Dept','Usia Proyek','Keterangan Minggu Lalu','Keterangan Saat Ini','Catatan SPK / PKS','Risk',
];
export const projectDataMoneyUnit=1_000_000;
export const portfolioWorkbookRowMax=1000;
export const portfolioWorkbookMetadataMax=1024*1024-4096;

export type SnapshotSource={row:number;values:(string|number|boolean|null)[]};
export type SnapshotHeader={id:string;year:number;month:number;revision:number;created_at:string;is_active?:boolean};
export type ImportResolution={row:number;customerId?:string;salesId?:string;pmId?:string;departmentId?:string};
export type ProjectReconciliation={rows:{row:number;code:string;name:string;action:'link'|'review'|'create'|'conflict';projectId?:string;projectCode?:string;projectName?:string;messages:string[];suggestions?:string[];resolvedValues?:Record<number,string>}[];linked:number;review:number;created:number;conflicts:number};
export type PublicationPreview={active:SnapshotHeader|null;expectedSnapshotId:string|null;expectedActiveSnapshotId:string|null;nextRevision:number;added:number;updated:number;removed:number;unchanged:number;count:number;token:string;reconciliation?:ProjectReconciliation;references?:{entries:{id:string;kind:string;label:string;unit_id:string|null}[];departments:{id:string;code:string;name:string}[]}};
export type SnapshotRow={source_row:number;project_code:string;project_id:string|null;link_state?:'linked'|'unlinked'|'unavailable';pm_unit?:PmUnit|null;owner_department?:Department|null;source_values:SnapshotSource['values'];operational_status?:'Open'|'Closed'|null;contract_amount:string|null;actual_amount:string|null;monthly_amounts:(string|null)[];paid_through_cutoff:string|null};
export type SnapshotReport={snapshot:SnapshotHeader|null;scope:'all'|'visible';rows:SnapshotRow[]};
export const snapshotFilters={pillar:6,customer:4,pm:28,sales:27,division:5,subpillar:7,billing:25,docs:26,owner:29,conclusion:30} as const;
// Presentation only: preserve immutable workbook values.
export function snapshotOwnerLabel(value:unknown):string{
  const label=String(value??'').trim();
  if(/^sls$/i.test(label))return 'SLG';
  return /^(pmo|opr|slg)$/i.test(label)?label.toUpperCase():label;
}
export const snapshotOwnerDepartment=(row:SnapshotRow)=>snapshotOwnerLabel(row.owner_department?.code??row.source_values[snapshotFilters.owner]);
// Normalize presentation and filter values, never the immutable source cells.
export function snapshotOperationalCategory(field:'status'|'billing'|'docs',value:unknown):string {
  const raw=String(value??'').trim();
  if(!raw||/^[—–-]$/.test(raw))return 'Belum tersedia';
  const code=raw.toUpperCase();
  if(field==='status')return ['OPEN','AKTIF'].includes(code)?'Aktif':['CLOSE','CLOSED','SELESAI'].includes(code)?'Selesai':raw;
  if(field==='billing')return ['Y','YA'].includes(code)?'Ya':['N','TIDAK'].includes(code)?'Tidak':raw;
  if(['LKP','LENGKAP'].includes(code))return 'Lengkap';
  if(['PKS','SPK'].includes(code))return code;
  return code==='0'?'Kode 0':raw;
}
// Compact Dashboard labels; canonical import, filters and stored rows stay unchanged.
export function snapshotDashboardCategory(field:'billing'|'docs',value:unknown):string {
  const label=snapshotOperationalCategory(field,value);
  return field==='billing'?(label==='Ya'?'Y':label==='Tidak'?'N':label):label==='Lengkap'?'LKP':label;
}
export function snapshotPillarValue(value:unknown):Pillar|null {
  const text=String(value??'').trim();
  const known=resolvePillar(text)?.label;
  if(known)return known;
  switch(text.toLocaleLowerCase('id')){
    case 'infrastructure':return 'IT Infrastructure';
    case 'manage services':return 'Managed Services';
    case 'software':return 'Software Development';
    default:return null;
  }
}
export function snapshotMatchesQuery(row:SnapshotRow,query:string){
  const key=query.trim().normalize('NFKC').toLocaleLowerCase('id');
  return !key||[row.project_code,row.project_id,row.source_values[2],row.source_values[4],row.source_values[28],
    row.source_values[6],snapshotPillarValue(row.source_values[6]),row.source_values[7]].map(value=>String(value??''))
    .join(' ').normalize('NFKC').toLocaleLowerCase('id').includes(key);
}
export function snapshotMoney(value:bigint|string|null){return value===null?'—':'Rp '+BigInt(value).toLocaleString('id-ID')}
export function snapshotDecimal(value:string|null){
  if(value===null)return '—';
  const [integer,fraction='']=value.split('.');
  const sign=integer.startsWith('-')?'-':'';
  return sign+'Rp '+BigInt(integer.replace('-','')).toLocaleString('id-ID')+(fraction&&/[1-9]/.test(fraction)?','+fraction:'');
}
export function sumKnown(values:(string|null)[]){
  const known=values.filter((v):v is string=>v!==null);
  return known.length?known.reduce((s,v)=>s+BigInt(v),0n):null;
}
export function snapshotTotal(rows:SnapshotRow[],field:'contract_amount'|'actual_amount'){return sumKnown(rows.map(r=>r[field]))}
export function snapshotForecast(rows:SnapshotRow[],month:number){return sumKnown(rows.flatMap(r=>r.monthly_amounts.slice(month)))}

// C330: sum each positive balance, not the net of contracts and actuals.
export function snapshotOutstanding(rows:Pick<SnapshotRow,'contract_amount'|'actual_amount'>[]){
  return sumKnown(rows.map(row=>{
    if(row.contract_amount===null||row.actual_amount===null)return null;
    const balance=BigInt(row.contract_amount)-BigInt(row.actual_amount);
    return (balance>0n?balance:0n).toString();
  }));
}

// C335: cutoff actual is compared to both the period and annual targets.
// Caller supplies the complete authorized portfolio, never a filtered subset.
// An ACL-limited report must not expose corporate-wide achievement.
export function snapshotTargetProgress(rows:Pick<SnapshotRow,'actual_amount'>[],fullScope:boolean,annual:bigint|null,period:bigint|null){
  const actual=fullScope&&rows.length&&rows.every(r=>r.actual_amount!==null)?sumKnown(rows.map(r=>r.actual_amount)):null;
  const percentage=(denominator:bigint|null)=>{
    if(actual===null||denominator===null||denominator<=0n)return null;
    // Match v133's nearest-tenth display, including signed halfway values,
    // without losing Rupiah precision before rounding the ratio.
    const magnitude=(actual<0n?-actual:actual)*1000n;
    const tenths=(magnitude*2n+denominator)/(denominator*2n);
    return (actual<0n?-1:1)*Number(tenths)/10;
  };
  return {annual:percentage(annual),period:percentage(period)};
}

// C347: display/filter aliases only; source workbook values remain immutable.
export function snapshotConclusion(value:SnapshotSource['values'][number]|undefined):string {
  const label=String(value??'').trim();
  if(!label||/^(?:tanpa\s+conclusion|tidak ada conclusion|bau|business\s+as\s+usual|[—–-])$/i.test(label))return 'BAU';
  return ['Merah','Kuning','Hijau'].find(risk=>risk.toLowerCase()===label.toLowerCase())??label;
}

export function snapshotProjectRisk(row:SnapshotRow):'Critical'|'BAU'{
  const risk=String(row.source_values[34]??'').trim().toLowerCase();
  return risk==='perlu atensi'?'Critical':risk==='bau'?'BAU':snapshotConclusion(row.source_values[snapshotFilters.conclusion])==='Merah'?'Critical':'BAU';
}

// C362: use only known v122 risk categories; BAU and unknown labels are neutral.
export function snapshotConclusionClass(value:SnapshotSource['values'][number]|undefined):string {
  switch(snapshotConclusion(value).toLowerCase()){
    case 'merah':return 'snapshot-conclusion-red';
    case 'kuning':return 'snapshot-conclusion-amber';
    case 'hijau':return 'snapshot-conclusion-green';
    default:return 'snapshot-conclusion-neutral';
  }
}

const unitKey=(value:string)=>value.trim().normalize('NFKC').replace(/\s+/g,' ').toLocaleLowerCase('id');
export function snapshotPmCandidates(rows:SnapshotRow[],divisions:string[]=[],owners:string[]=[]){
  if(owners.length){
    const keys=new Set(owners.map(owner=>unitKey(snapshotOwnerLabel(owner))));
    return rows.filter(row=>{
      const owner=unitKey(snapshotOwnerDepartment(row));
      return row.pm_unit&&keys.has(owner)&&
        [row.pm_unit.code,row.pm_unit.name].some(unit=>unitKey(snapshotOwnerLabel(unit))===owner);
    });
  }
  if(!divisions.length)return rows;
  const keys=new Set(divisions.map(unitKey));
  return rows.filter(row=>row.pm_unit
    ?[row.pm_unit.name,row.pm_unit.code].some(value=>keys.has(unitKey(value)))
    :keys.has(unitKey(String(row.source_values[5]??''))));
}
