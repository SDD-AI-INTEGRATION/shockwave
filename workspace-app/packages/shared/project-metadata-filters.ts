import type {ProjectRow} from './domain';
import {projectCustomer} from './project-list';

// Only authorized ProjectRow metadata is considered. No financial snapshot
// endpoint, hidden workbook row or cross-user catalogue is queried.
export const projectMetadataLabels={
  customer:'Pelanggan',
  division:'Divisi',
  subpillar:'Subpilar',
  pm:'Project Manager',
  sales:'Sales',
  owner:'Unit PM',
} as const;
export type ProjectMetadataField=keyof typeof projectMetadataLabels;
export type ProjectMetadataFilters=Partial<Record<ProjectMetadataField,string[]>>;
const text=(value:unknown)=>String(value??'').trim();
const key=(value:string)=>value.normalize('NFKC').replace(/\s+/g,' ').toLocaleLowerCase('id');
export function projectMetadataValue(row:ProjectRow,field:ProjectMetadataField):string{
  switch(field){
    case 'customer':return text(projectCustomer(row));
    case 'division':return text(row.migrationSource?.values[5])||text(row.pmUnit?.name);
    case 'subpillar':return text(row.sub);
    case 'pm':return text(row.detail.pm);
    case 'sales':return text(row.detail.sales);
    case 'owner':return text(row.pmUnit?.code||row.pmUnit?.name);
  }
}
export function projectMetadataOptions(rows:readonly ProjectRow[],field:ProjectMetadataField):string[]{
  const byKey=new Map<string,string>();
  for(const row of rows){
    const value=projectMetadataValue(row,field);
    if(value&&!byKey.has(key(value)))byKey.set(key(value),value);
  }
  return [...byKey.values()].sort((a,b)=>a.localeCompare(b,'id',{numeric:true}));
}
export function matchesProjectMetadata(row:ProjectRow,filters:ProjectMetadataFilters):boolean{
  return (Object.keys(projectMetadataLabels) as ProjectMetadataField[]).every(field=>{
    const choices=filters[field];
    return !choices?.length||choices.some(value=>key(value)===key(projectMetadataValue(row,field)));
  });
}
