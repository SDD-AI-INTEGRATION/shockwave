import { useEffect, useState } from 'react';
import { formatContractValue, type ProjectRow } from '../../../packages/shared/domain';
import type { ProjectPortfolioDetail } from './project-portfolio-fields';
import { SnapshotProjectDetail } from './snapshot-project-detail';
import { ApiError, api, Button, ErrorBox, PendingStatus } from './ui';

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
  const [scopeDetails,setScopeDetails]=useState<{value:string;billing:string;notes:string;weeklyNotes:{lastWeek:string;currentWeek:string}}>();
  useEffect(()=>{
    if(!assignedWorkbookAccess||financeAccess||!canEdit)return;
    let alive=true;
    api<typeof scopeDetails>('/projects/'+project.id+'/operations-edit-detail').then(value=>{if(alive)setScopeDetails(value)}).catch(()=>{});
    return ()=>{alive=false};
  },[project,assignedWorkbookAccess,financeAccess,canEdit]);
  const detail=scopeDetails?{...project.detail,value:scopeDetails.value,billing:scopeDetails.billing,notes:scopeDetails.notes}:project.detail;
  const fields=[
    ['Nomor proyek',project.code||project.id],['Nama proyek',detail.name],['Pelanggan',detail.customer],
    ['Project Manager',detail.pm],['Sales',detail.sales],['Pilar',project.pillar],
    ['Department pemegang proyek',project.ownerDepartment?.name],['Status',project.manualStatus??'Aktif'],
    ['Periode kontrak',detail.period],['Nilai kontrak (satuan penuh)',formatContractValue(detail.value).replace(/^(-?)Rp\.?\s*/i,'$1')],
    ['Ketentuan penagihan',detail.billing],['Sumber daya',detail.resourceCount],['Catatan SPK / PKS',detail.notes],
    ['Department Project Manager',project.pmUnit?.name],['Verifikasi',project.verification?'Diperlukan':'Tidak diperlukan'],
    ['Tanggal mulai kontrak',project.contractDates?.[0]],['Tanggal akhir kontrak',project.contractDates?.[1]],
    ['Keterangan minggu lalu',(scopeDetails?.weeklyNotes??project.weeklyNotes)?.lastWeek],['Keterangan saat ini',(scopeDetails?.weeklyNotes??project.weeklyNotes)?.currentWeek],
    ['Informasi terakhir',project.latestText],['Informasi sebelumnya',project.priorText],
  ];
  return <section className="panel padded ops-project-identity">
    <div className="split ops-heading"><div><h2>{detail.name}</h2><p className="muted">{[project.code,detail.customer,detail.pm&&`PM ${detail.pm}`,detail.period].filter(Boolean).join(' · ')}</p></div>
      <div className="heading-actions">{canEdit&&<Button className="button primary" onClick={()=>openProject(project)}>{showWorkbook?'Ubah detail dan invoice':'Ubah detail proyek'}</Button>}</div></div>
    <div className="ops-identity-inline"><h3>Identitas proyek</h3><dl className="detail-grid ops-identity-fields space-top">
      {fields.map(([label,value])=><div key={String(label)}><dt>{label}</dt><dd>{value===''||value==null?'—':value}</dd></div>)}
    </dl></div>
    {showWorkbook&&(error?<ErrorBox message={error}/>:finance?
      <SnapshotProjectDetail row={finance.row} period={finance.period} linked embedded operationsDetail/>:finance===null?
        <p className="muted">Data invoice belum tersedia untuk proyek ini.</p>:<PendingStatus message="Memuat data invoice…"/>)}
  </section>;
}
