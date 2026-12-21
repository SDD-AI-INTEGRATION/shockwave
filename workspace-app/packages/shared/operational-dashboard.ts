import {pillars,type ProjectRow} from './domain';

// Work only with the already-scoped project list supplied by the authenticated
// projects API. This helper never looks up other projects or financial fields.
type VisibleOperationalProject=Pick<ProjectRow,'status'|'pillar'|'weeklyNotes'>;

export function operationalDashboardSummary(rows:readonly VisibleOperationalProject[]){
  const total=rows.length;
  const active=rows.filter(row=>row.status==='Aktif').length;
  const completed=rows.filter(row=>row.status==='Selesai').length;
  const updated=rows.filter(row=>Boolean(row.weeklyNotes?.currentWeek.trim())).length;
  const pillarCounts=pillars.map(name=>({name,count:rows.filter(row=>row.pillar===name).length}));
  const percentage=(value:number)=>total?Math.round(value*100/total):0;
  return {total,active,completed,updated,notUpdated:total-updated,
    completedPct:percentage(completed),updatedPct:percentage(updated),
    pillarCounts};
}

// Explicit whitelist. Never include detail.value, billing, notes, imported
// revenue, simulated plan/actual, or finance-derived values in staff exports.
export const operationalExportHeaders=[
  'No','ID proyek','Kode proyek','Nama proyek','Pelanggan','Project Manager',
  'Sales','Pilar','Subpilar','Status','Periode',
  'Keterangan Minggu Lalu','Keterangan Saat Ini',
] as const;

type ExportProject=Pick<ProjectRow,'id'|'code'|'detail'|'pillar'|'sub'|'status'|'weeklyNotes'>;
export function operationalExportRows(rows:readonly ExportProject[]){
  return rows.map((row,index)=>[
    index+1,row.id,row.code??'',row.detail.name,row.detail.customer,
    row.detail.pm,row.detail.sales,row.pillar,row.sub,row.status,
    row.detail.period,row.weeklyNotes?.lastWeek??'',row.weeklyNotes?.currentWeek??'',
  ]);
}
