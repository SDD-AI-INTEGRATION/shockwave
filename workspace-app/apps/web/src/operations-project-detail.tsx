import { useEffect, useState } from 'react';
import { formatContractValue, type ProjectRow } from '../../../packages/shared/domain';
import type { ProjectPortfolioDetail } from './project-portfolio-fields';
import { SnapshotProjectDetail } from './snapshot-project-detail';
import { ApiError, api, Button, Dialog, ErrorBox, PendingStatus } from './ui';

export function OperationsProjectDetail({project,financeAccess,assignedWorkbookAccess,canEdit,openProject}:{project:ProjectRow;financeAccess:boolean;assignedWorkbookAccess?:boolean;canEdit:boolean;openProject:(project:ProjectRow)=>void}){
  const showWorkbook=financeAccess||assignedWorkbookAccess===true;
  const [identity,setIdentity]=useState(false);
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
  },[project.id,showWorkbook]);
  const {detail}=project;
  const fields=[
    ['Nomor proyek',project.code||project.id],['Nama proyek',detail.name],['Pelanggan',detail.customer],
    ['Project Manager',detail.pm],['Sales',detail.sales],['Pilar',project.pillar],
    ['Department pemegang proyek',project.ownerDepartment?.name],['Status',project.manualStatus??'Aktif'],
    ['Periode kontrak',detail.period],['Nilai kontrak (satuan penuh)',formatContractValue(detail.value).replace(/^(-?)Rp\.?\s*/i,'$1')],
    ['Ketentuan penagihan',detail.billing],['Sumber daya',detail.resourceCount],['Catatan SPK / PKS',detail.notes],
    ['Department Project Manager',project.pmUnit?.name],['Verifikasi',project.verification?'Diperlukan':'Tidak diperlukan'],
    ['Tanggal mulai kontrak',project.contractDates?.[0]],['Tanggal akhir kontrak',project.contractDates?.[1]],
    ['Keterangan minggu lalu',project.weeklyNotes?.lastWeek],['Keterangan saat ini',project.weeklyNotes?.currentWeek],
    ['Informasi terakhir',project.latestText],['Informasi sebelumnya',project.priorText],
  ];
  return <section className="panel padded ops-project-identity">
    <div className="split ops-heading"><div><h2>{detail.name}</h2><p className="muted">{[project.code,detail.customer,detail.pm&&`PM ${detail.pm}`,detail.period].filter(Boolean).join(' · ')}</p></div>
      <div className="heading-actions"><Button className="button" onClick={()=>setIdentity(true)}>Identitas proyek</Button>{canEdit&&<Button className="button primary" onClick={()=>openProject(project)}>{financeAccess?'Ubah detail dan invoice':'Ubah detail proyek'}</Button>}</div></div>
    {identity&&<Dialog title="Identitas Proyek" className="ops-identity-dialog" restoreFocus close={()=>setIdentity(false)}><div className="dialog-content">
    <dl className="detail-grid ops-identity-fields space-top">
      {fields.map(([label,value])=><div key={String(label)}><dt>{label}</dt><dd>{value===''||value==null?'—':value}</dd></div>)}
    </dl></div></Dialog>}
    {showWorkbook&&(error?<ErrorBox message={error}/>:finance?
      <SnapshotProjectDetail row={finance.row} period={finance.period} linked embedded operationsDetail/>:finance===null?
        <p className="muted">Data invoice belum tersedia untuk proyek ini.</p>:<PendingStatus message="Memuat data invoice…"/>)}
  </section>;
}
