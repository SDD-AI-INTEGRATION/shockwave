import type {Pool} from 'pg';

export type PmUnit={name:string;code:string};
const key=(value:unknown)=>String(value??'').trim().normalize('NFKC').replace(/\s+/g,' ').toLocaleLowerCase('id');

// Project alias p is mandatory. Master identity takes precedence over the
// authorization owner; an unassigned PM never inherits the owner's unit.
export const projectPmUnitJoins=`
  LEFT JOIN master_entries pm_master ON pm_master.id=p.master_pm_id AND pm_master.kind='pm'
  LEFT JOIN users pm_person ON pm_person.id=pm_master.user_id
  LEFT JOIN users pm_owner ON pm_owner.id=p.manager_id
  LEFT JOIN master_units pm_unit ON pm_unit.id=CASE
    WHEN p.master_pm_id IS NOT NULL THEN CASE WHEN pm_master.user_id IS NOT NULL THEN pm_person.master_unit_id ELSE pm_master.unit_id END
    WHEN NOT p.pm_unassigned THEN pm_owner.master_unit_id
    ELSE NULL END`;
export const projectPmUnitSelect="CASE WHEN pm_unit.id IS NOT NULL THEN jsonb_build_object('name',pm_unit.name,'code',pm_unit.code) END";
export const projectOwnerDepartmentJoin='LEFT JOIN master_units owner_department ON owner_department.id=p.owner_department_id';
export const projectOwnerDepartmentSelect="CASE WHEN owner_department.id IS NOT NULL THEN jsonb_build_object('id',owner_department.id,'name',owner_department.name,'code',owner_department.code) END";
export const projectPmLabel="CASE WHEN p.master_pm_id IS NOT NULL THEN p.master_pm_name WHEN NOT p.pm_unassigned THEN pm_owner.name END";

type Candidate={label:string;unit:PmUnit|null};
export async function masterPmCandidates(db:Pool){
  const {rows}=await db.query<Candidate>(`SELECT coalesce(u.name,m.name) AS label,
    CASE WHEN unit.id IS NOT NULL THEN jsonb_build_object('name',unit.name,'code',unit.code) END AS unit
    FROM master_entries m LEFT JOIN users u ON u.id=m.user_id
    LEFT JOIN master_units unit ON unit.id=CASE WHEN m.user_id IS NOT NULL THEN u.master_unit_id ELSE m.unit_id END
    WHERE m.kind='pm'`);
  const byName=new Map<string,Candidate[]>();
  for(const row of rows){const name=key(row.label);if(name)byName.set(name,[...(byName.get(name)??[]),row]);}
  return byName;
}

// Workbook-only names can resolve metadata for an admin, never a project ID
// or an access grant. Ambiguous names and stale linked PM labels remain unmapped.
export function snapshotPmUnit(row:{link_state:string;source_values:unknown[];pm_label:string|null;pm_unit:PmUnit|null},candidates:Map<string,Candidate[]>){
  const name=key(row.source_values[28]);
  if(!name)return null;
  if(row.link_state==='linked')return name===key(row.pm_label)?row.pm_unit:null;
  if(row.link_state!=='unlinked')return null;
  const matches=candidates.get(name)??[];
  return matches.length===1?matches[0].unit:null;
}
