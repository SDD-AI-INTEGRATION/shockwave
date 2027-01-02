import {resolvePillar,type ProjectRow} from './domain';
import type {SnapshotRow,SnapshotSource} from './portfolio-snapshot';

function canonicalValues(source:SnapshotSource['values']):SnapshotSource['values']{
  const values:Array<SnapshotSource['values'][number]>=Array.from({length:source.length>34?35:34},(_,index)=>source[index]??null);
  if(source.length<=32){
    values[31]=null;
    values[32]=source[31]??null;
  }
  return values;
}

// The caller supplies only projects returned by the authorized operational list.
// UUID membership is the sole join key; source codes/names never grant a link.
export function snapshotViewRows(rows:SnapshotRow[],projects:ProjectRow[],active:boolean,preserveReportStatus=false):SnapshotRow[]{
  const authorized=new Map(projects.map(project=>[project.id,project]));
  return rows.map(row=>{
    const source_values=canonicalValues(row.source_values);
    const view:SnapshotRow={...row,source_values,monthly_amounts:[...row.monthly_amounts],
      pm_unit:row.pm_unit?{...row.pm_unit}:row.pm_unit};
    const project=active&&row.project_id?authorized.get(row.project_id):undefined;
    if(!project)return view;

    source_values[2]=project.detail.name;
    if(project.code){view.project_code=project.code;source_values[1]=project.code;}
    source_values[4]=project.detail.customer||null;
    const pillar=project.references&&(resolvePillar(project.references.pillarId)??resolvePillar(project.references.pillar));
    if(pillar)source_values[6]=pillar.label;
    source_values[7]=project.sub||null;
    source_values[8]=project.contractDates?.[0]??null;
    source_values[9]=project.contractDates?.[1]??null;
    if(!preserveReportStatus){if(project.manualStatus==='Aktif')source_values[24]='Open';
      else if(project.manualStatus==='Selesai')source_values[24]='Close';}
    source_values[27]=project.detail.sales||null;
    source_values[28]=project.detail.pm||null;
    if(project.ownerDepartment!==undefined){
      view.owner_department=project.ownerDepartment;
      source_values[29]=project.ownerDepartment?.code??null;
    }
    if(project.weeklyNotes){
      source_values[31]=project.weeklyNotes.lastWeek||null;
      source_values[32]=project.weeklyNotes.currentWeek||null;
    }
    source_values[33]=project.detail.notes||null;
    view.pm_unit=project.pmUnit?{...project.pmUnit}:null;
    // Financial source cells (10..23), billing status (25), document status,
    // division, department and Conclusion retain their workbook meaning.
    return view;
  });
}
