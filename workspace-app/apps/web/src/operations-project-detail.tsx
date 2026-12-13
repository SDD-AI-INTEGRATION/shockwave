import { useEffect, useState } from 'react';
import { formatContractValue, type ProjectRow } from '../../../packages/shared/domain';
import type { ProjectPortfolioDetail } from './project-portfolio-fields';
import { MonthlyInvoice } from './snapshot-project-detail';
import { ApiError, api, ErrorBox, PendingStatus } from './ui';

export function OperationsProjectDetail({project,financeAccess}:{project:ProjectRow;financeAccess:boolean}){
  const [finance,setFinance]=useState<ProjectPortfolioDetail|null>();
  const [error,setError]=useState('');
  useEffect(()=>{
    if(!financeAccess)return;
    let active=true;
    api<ProjectPortfolioDetail|null>('/projects/'+project.id+'/portfolio-detail').then(value=>{
      if(active)setFinance(value);
    }).catch(error=>{
      if(!active)return;
      if (error instanceof ApiError && error.status === 404) setFinance(null);
      else setError(error.message);
    });
    return ()=>{active=false};
  },[project.id,financeAccess]);
  const {detail}=project;
  const fields=[
    ['Nomor proyek',project.code||project.id],['Nama proyek',detail.name],['Pelanggan',detail.customer],
    ['Project Manager',detail.pm],['Sales',detail.sales],['Pilar',project.pillar],
    ['Department pemegang proyek',project.ownerDepartment?.name],['Status',project.manualStatus??'Aktif'],
    ['Periode kontrak',detail.period],['Nilai kontrak',formatContractValue(detail.value)],
    ['Ketentuan penagihan',detail.billing],['Sumber daya',detail.resourceCount],['Catatan SPK / PKS',detail.notes],
    ['Keterangan minggu lalu',project.weeklyNotes?.lastWeek],['Keterangan saat ini',project.weeklyNotes?.currentWeek],
  ];
  return <section className="panel padded ops-project-identity">
    <h2>Identitas Proyek</h2>
    <dl className="detail-grid space-top">
      {fields.map(([label,value])=><div key={String(label)}><dt>{label}</dt><dd>{value===''||value==null?'—':value}</dd></div>)}
    </dl>
    {financeAccess&&(error?<ErrorBox message={error}/>:finance?
      <MonthlyInvoice year={finance.period.year} values={finance.row.monthly_amounts}/>:finance===null?
        <p className="muted">Data invoice belum tersedia untuk proyek ini.</p>:<PendingStatus message="Memuat data invoice…"/>)}
  </section>;
}
