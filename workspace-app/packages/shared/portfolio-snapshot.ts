import type {PmUnit} from './domain';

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
export const projectDataMoneyUnit=1_000_000;
export const portfolioWorkbookRowMax=1000;
export const portfolioWorkbookMetadataMax=1024*1024-4096;

export type SnapshotSource={row:number;values:(string|number|boolean|null)[]};
export type SnapshotHeader={id:string;year:number;month:number;revision:number;created_at:string;is_active?:boolean};
export type ProjectReconciliation={rows:{row:number;code:string;name:string;action:'link'|'review'|'create'|'conflict';projectId?:string;projectCode?:string;projectName?:string;messages:string[]}[];linked:number;review:number;created:number;conflicts:number};
export type PublicationPreview={active:SnapshotHeader|null;expectedSnapshotId:string|null;expectedActiveSnapshotId:string|null;nextRevision:number;added:number;updated:number;removed:number;unchanged:number;count:number;token:string;reconciliation?:ProjectReconciliation};
export type SnapshotRow={source_row:number;project_code:string;project_id:string|null;link_state?:'linked'|'unlinked'|'unavailable';pm_unit?:PmUnit|null;source_values:SnapshotSource['values'];contract_amount:string|null;actual_amount:string|null;monthly_amounts:(string|null)[];paid_through_cutoff:string|null};
export type SnapshotReport={snapshot:SnapshotHeader|null;scope:'all'|'visible';rows:SnapshotRow[]};
export const snapshotFilters={pillar:6,customer:4,pm:28,sales:27,division:5,subpillar:7,billing:25,docs:26,owner:29,conclusion:30} as const;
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
// Do not report a corporate-wide percentage for a filtered or ACL-limited view.
export function snapshotTargetProgress(rows:Pick<SnapshotRow,'actual_amount'>[],fullScope:boolean,annual:bigint|null,period:bigint|null){
  const actual=fullScope&&rows.length&&rows.every(r=>r.actual_amount!==null)?sumKnown(rows.map(r=>r.actual_amount)):null;
  const percentage=(denominator:bigint|null)=>actual!==null&&denominator!==null&&denominator>0n?Number(actual*1000n/denominator)/10:null;
  return {annual:percentage(annual),period:percentage(period)};
}

// C347: display/filter aliases only; source workbook values remain immutable.
export function snapshotConclusion(value:SnapshotSource['values'][number]|undefined):string {
  const label=String(value??'').trim();
  if(!label||/^(?:tanpa\s+conclusion|tidak ada conclusion|bau|business as usual|[—–-])$/i.test(label))return 'BAU';
  return ['Merah','Kuning','Hijau'].find(risk=>risk.toLowerCase()===label.toLowerCase())??label;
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

// G5.7: v133 PM options follow configured master units, not workbook owner text.
 // Unmapped historical rows retain the existing C372 co-occurrence behavior.
const unitKey=(value:string)=>value.trim().normalize('NFKC').replace(/\s+/g,' ').toLocaleLowerCase('id');
export function snapshotPmCandidates(rows:SnapshotRow[],divisions:string[]=[],owners:string[]=[]){
  if(!divisions.length&&!owners.length)return rows;
  const keys=new Set((owners.length?['PMO']:divisions).map(unitKey));
  return rows.filter(row=>row.pm_unit
    ?[row.pm_unit.name,row.pm_unit.code].some(value=>keys.has(unitKey(value)))
    :(!divisions.length||divisions.includes(String(row.source_values[5]??'')))&&
      (!owners.length||owners.includes(String(row.source_values[29]??''))));
}
