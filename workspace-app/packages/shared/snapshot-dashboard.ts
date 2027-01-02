import {resolvePillar,type ProjectRow} from './domain';
import type {SnapshotRow,SnapshotSource} from './portfolio-snapshot';
import {snapshotViewRows} from './snapshot-view';

export type ReportDashboardRow=SnapshotRow&{readonly view_origin:'report';readonly row_key:string};
export type NativeDashboardRow=SnapshotRow&{
  readonly view_origin:'project';readonly row_key:string;
  contract_amount:null;actual_amount:null;monthly_amounts:null[];paid_through_cutoff:null;
};
export type DashboardRow=ReportDashboardRow|NativeDashboardRow;

export function isNativeDashboardRow(row:SnapshotRow):row is NativeDashboardRow{
  return ('view_origin' in row) && row.view_origin === 'project';
}

export function dashboardRowKey(row:SnapshotRow):string{
  return ('row_key' in row) && typeof row.row_key === 'string' ? row.row_key : 'report:' + row.source_row;
}

// Call at report export/publication boundaries, including for untagged API rows.
// Negative display ordinals can never represent an original workbook source row.
export function assertReportRows(rows:readonly SnapshotRow[]):void{
  if(rows.some(row => !Number.isInteger(row.source_row) || row.source_row < 2 ||
    ('view_origin' in row && row.view_origin !== 'report'))){
    throw Error('Ekspor laporan hanya dapat memuat baris dari laporan terpilih.');
  }
}

// Use this cohort for financial totals, target progress, report detail and export.
// A native project's absent finance must not become a missing report actual.
export function dashboardReportRows(rows:readonly SnapshotRow[]):SnapshotRow[]{
  const members=rows.filter(row=>!isNativeDashboardRow(row));
  assertReportRows(members);
  return members;
}

export function operationalStatus(project:ProjectRow|undefined):'Open'|'Closed'|null{const status=project?.manualStatus??project?.status;return status==='Aktif'?'Open':status==='Selesai'?'Closed':null;}

function nativeRow(project:ProjectRow,ordinal:number):NativeDashboardRow{
  const values:SnapshotSource['values']=Array.from({length:34},()=>null);
  const pillar=project.references&&(resolvePillar(project.references.pillarId)??resolvePillar(project.references.pillar));
  const status=project.manualStatus??project.status;
  // ProjectRow exposes the operational UUID, not a separate business code.
  values[1]=project.id;
  values[2]=project.detail.name;
  values[4]=project.detail.customer||null;
  values[6]=pillar?.label??project.pillar;
  values[7]=project.sub||null;
  values[8]=project.contractDates?.[0]||null;
  values[9]=project.contractDates?.[1]||null;
  values[24]=status==='Aktif'?'Open':status==='Selesai'?'Close':null;
  values[27]=project.detail.sales||null;
  values[28]=project.detail.pm||null;
  values[29]=project.ownerDepartment?.code??null;
  values[31]=project.weeklyNotes?.lastWeek||null;
  values[32]=project.weeklyNotes?.currentWeek||null;
  values[33]=project.detail.notes||null;
  return {
    view_origin:'project',row_key:'project:'+project.id,source_row:-ordinal,
    project_code:project.id,project_id:project.id,link_state:'linked',
    pm_unit:project.pmUnit?{...project.pmUnit}:null,owner_department:project.ownerDepartment,source_values:values,operational_status:operationalStatus(project),
    contract_amount:null,actual_amount:null,monthly_amounts:Array.from({length:12},()=>null),paid_through_cutoff:null,
  };
}

// Both project arrays must already be authorized. Only the current workflow
// catalogue supplies additions; the broader authorized catalogue may refresh
// metadata of existing linked report rows without resurrecting removed projects.
// No name, code or presentation-number matching grants a link or membership.
export function dashboardViewRows(
  reportRows:SnapshotRow[],currentProjects:ProjectRow[],active:boolean,
  metadataProjects:ProjectRow[]=currentProjects,
):DashboardRow[]{
  assertReportRows(reportRows);
  const authorized=new Map([...currentProjects,...metadataProjects].map(project=>[project.id,project]));
  const rows:DashboardRow[]=snapshotViewRows(reportRows,metadataProjects,active).map<ReportDashboardRow>((row,index)=>{
    // Stat Proy is the published status; Stat Opr is the authorized current operational status.
    row.source_values[24]=reportRows[index].source_values[24]??null;
    const project=active&&row.project_id?authorized.get(row.project_id):undefined;
    return {...row,operational_status:operationalStatus(project),view_origin:'report',row_key:'report:'+row.source_row};
  });
  if(!active)return rows;

  const represented=new Set(reportRows.flatMap(row=>row.project_id?[row.project_id]:[]));
  let ordinal=0;
  for(const project of currentProjects){
    if(represented.has(project.id))continue;
    represented.add(project.id);
    rows.push(nativeRow(project,++ordinal));
  }
  return rows;
}

// Counts refer to authorized visible rows only, not the universe of projects.
// Workbook-only rows can be unlinked; native current rows have no workbook
// financial amounts. Neither category is inferred from matching names/codes.
export function dashboardCohortCounts(rows:readonly DashboardRow[]){
  let workbook=0,linkedWorkbook=0,unlinkedWorkbook=0,currentOnly=0;
  for(const row of rows){
    if(isNativeDashboardRow(row)){currentOnly++;continue}
    workbook++;
    if(row.project_id)linkedWorkbook++;else unlinkedWorkbook++;
  }
  return {total:rows.length,workbook,linkedWorkbook,unlinkedWorkbook,currentOnly};
}
