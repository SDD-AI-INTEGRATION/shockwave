import {Card as UiCard,CardHeader as UiCardHeader,CardContent as UiCardContent} from './restyle-components';
import { useEffect, useState } from 'react';
import { formatContractValue, parseContractDates, type ProjectRow } from '../../../packages/shared/domain';
import {snapshotProjectAge} from '../../../packages/shared/snapshot-table';
import {snapshotOperationalCategory} from '../../../packages/shared/portfolio-snapshot';
import {operationalStatus} from '../../../packages/shared/snapshot-dashboard';
import type { ProjectPortfolioDetail } from './project-portfolio-fields';
import { SnapshotProjectDetail } from './snapshot-project-detail';
import { ApiError, api, Button, ErrorBox, PendingStatus } from './ui';

type ScopedOperationsDetail={value:string;billing:string;notes:string;weeklyNotes:{lastWeek:string;currentWeek:string}};
export function useScopedOperationsDetail(project:ProjectRow|undefined,enabled:boolean){
  const [result,setResult]=useState<{project:ProjectRow;detail?:ScopedOperationsDetail;error?:string}>();
  useEffect(()=>{
    if(!project||!enabled)return;
    let alive=true;
    api<ScopedOperationsDetail>('/projects/'+project.id+'/operations-edit-detail').then(detail=>{if(alive)setResult({project,detail})}).catch(error=>{if(alive)setResult({project,error:error.message})});
    return ()=>{alive=false};
  },[project,enabled]);
  return enabled&&project&&result?.project===project?result:undefined;
}

export function OperationsProjectDetail({project,financeAccess,assignedWorkbookAccess,canEdit,openProject}:{project:ProjectRow;financeAccess:boolean;assignedWorkbookAccess?:boolean;canEdit:boolean;openProject:(project:ProjectRow)=>void}){
  const showWorkbook=financeAccess||assignedWorkbookAccess===true;
  const [finance,setFinance]=useState<ProjectPortfolioDetail|null>();
  const [error,setError]=useState('');
  useEffect(()=>{
    if(!showWorkbook)return;
    let active=true;
    api<ProjectPortfolioDetail|null>('/projects/'+project.id+'/portfolio-detail').then(value=>{
      if(active)setFinance(value);
    }).catch(error=>{
      if(!active)return;
      if (error instanceof ApiError && error.status === 404) setFinance(null);
      else setError(error.message);
    });
    return ()=>{active=false};
  },[project,showWorkbook]);
  const scopeDetails=useScopedOperationsDetail(project,Boolean(assignedWorkbookAccess&&!financeAccess&&canEdit))?.detail;
  const detail=scopeDetails?{...project.detail,value:scopeDetails.value,billing:scopeDetails.billing,notes:scopeDetails.notes}:project.detail;
  const projectDates=project.contractDates??parseContractDates(detail.period);
  const ageValues=Array<string|null>(25).fill(null);ageValues[8]=projectDates?.[0]??null;ageValues[24]=project.manualStatus??project.status??null;
  const age=snapshotProjectAge({source_values:ageValues});
  const fields=[
    ['Nomor proyek',project.code||project.id],['Nama proyek',detail.name],['Pelanggan',detail.customer],
    ['Project Manager',detail.pm],['Sales',detail.sales],['Pilar',project.pillar],['Subpilar',project.sub||finance?.row.source_values[7]],['Usia Proyek',age==='Kosong'?'-':age],
    ['Department pemegang proyek',project.ownerDepartment?.name],
    ...(showWorkbook?[['Stat Proy',finance?.row.source_row?snapshotOperationalCategory('status',finance.row.source_values[24]):'Belum tersedia']]:[]),['Stat Opr',operationalStatus(project)??'-'],
    ['Periode kontrak',detail.period],['Nilai kontrak (satuan penuh)',formatContractValue(detail.value).replace(/^(-?)Rp\.?\s*/i,'$1')],
    ['Ketentuan penagihan',detail.billing],['Sumber daya',detail.resourceCount],['Catatan SPK / PKS',detail.notes],
    ['Department Project Manager',project.pmUnit?.name],['Verifikasi',project.verification?'Diperlukan':'Tidak diperlukan'],
    ['Tanggal mulai kontrak',project.contractDates?.[0]],['Tanggal akhir kontrak',project.contractDates?.[1]],
    ['Keterangan minggu lalu',(scopeDetails?.weeklyNotes??project.weeklyNotes)?.lastWeek],['Keterangan saat ini',(scopeDetails?.weeklyNotes??project.weeklyNotes)?.currentWeek],
    ['Informasi terakhir',project.latestText],['Informasi sebelumnya',project.priorText],
    ...(finance?[['Divisi',finance.row.source_values[5]]]:[]),
  ];
  return <UiCard layout="existing" className="panel padded ops-project-identity">
    <UiCardHeader as="div" layout="existing" className="split ops-heading"><div><h2>{detail.name}</h2><p className="muted">{[project.code,detail.customer,detail.pm&&`PM ${detail.pm}`,detail.period].filter(Boolean).join(' · ')}</p></div>
      <div className="heading-actions">{canEdit&&<Button className="button primary" onClick={()=>openProject(project)}>{showWorkbook?'Ubah detail dan invoice':'Ubah detail proyek'}</Button>}</div></UiCardHeader>
    <UiCardContent layout="existing"><div className="ops-identity-inline"><h3>Identitas proyek</h3><dl className="detail-grid ops-identity-fields space-top">
      {fields.map(([label,value])=><div key={String(label)}><dt>{label}</dt><dd>{value===''||value==null?'—':value}</dd></div>)}
    </dl></div>
    {showWorkbook&&(error?<ErrorBox message={error}/>:finance?
      <SnapshotProjectDetail row={finance.row} period={finance.period} linked embedded operationsDetail operationalNotes={{lastWeek:(scopeDetails?.weeklyNotes??project.weeklyNotes)?.lastWeek,currentWeek:(scopeDetails?.weeklyNotes??project.weeklyNotes)?.currentWeek,contract:detail.notes}}/>:finance===null?
        <p className="muted">Data invoice belum tersedia untuk proyek ini.</p>:<PendingStatus message="Memuat data invoice…"/>)}</UiCardContent>
  </UiCard>;
}
