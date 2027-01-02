import {Eye, Archive} from 'lucide-react';

import {snapshotConclusionClass,snapshotDashboardCategory,snapshotOperationalCategory,snapshotOwnerDepartment,snapshotPillarValue,type SnapshotRow} from '../../../packages/shared/portfolio-snapshot';
import {snapshotDateLabel,snapshotProjectAge,snapshotAgeRisk} from '../../../packages/shared/snapshot-table';
import {isNativeDashboardRow} from '../../../packages/shared/snapshot-dashboard';
import {SnapshotMoney} from './snapshot-money';
import {Button,Pill,type Column} from './ui';

type SnapshotTableOptions={
  openDetail:(row:SnapshotRow)=>void;

  linkedAvailable:(row:SnapshotRow)=>boolean;
  archiveProject?:(id:string)=>void;
  weeklyReportAvailable?:(id:string)=>boolean;
  year?:number;
  admin?:boolean;
};
const source=(row:SnapshotRow,index:number)=>String(row.source_values[index]??'').trim()||'—';
const invoiceMonths=['Jan','Feb','Mar','Apr','Mei','Jun','Jul','Agu','Sep','Okt','Nov','Des'];
export const defaultDashboardColumns=['number','code','name','customer','division','contract','actual','pillar','subpillar','start','end',
  'conclusion','project-risk','status','operational-status','billing','docs','sales','owner','pm','last-week','note','detail'];
export const dashboardProjectLabels={name:'Project Desc',customer:'Cust.',division:'Div.',billing:'Stat. Penagihan',owner:'Dept'};
const note=(row:SnapshotRow,previous:boolean)=>previous
  ?row.source_values.length>32?source(row,31):'—'
  :source(row,row.source_values.length>32?32:31);

// Sorting is controlled by the caller so exports and drawer navigation use the
// same complete ordered rows, independently of pagination or hidden columns.
export function WeeklyReportLink({id,name}:{id:string;name:string}){
  return <a className="icon-button" target="_blank" rel="noopener" href={'#operations/'+encodeURIComponent(id)+'/detail'}
    title="Buka Detail Operasional" aria-label={'Buka Detail Operasional · '+name} onClick={event=>event.stopPropagation()}><Eye size={17} aria-hidden="true"/></a>;
}

export function snapshotTableColumns({openDetail,linkedAvailable,archiveProject,weeklyReportAvailable,year,admin}:SnapshotTableOptions):Column<SnapshotRow>[] {
  const adminActual:Column<SnapshotRow>={id:'actual',label:'Realisasi revenue',className:'col-portfolio-amount',sortable:true,render:row=><SnapshotMoney dashboard whole value={row.actual_amount}/>};
  const adminRisk:Column<SnapshotRow>={id:'project-risk',label:'Risk',sortable:true,render:row=><span className={'dashboard-risk-badge '+(snapshotAgeRisk(row)==='Perlu Atensi'?'attention':'bau')}>{snapshotAgeRisk(row)}</span>};
  return [
    ...(admin?[{id:'number',label:'No.',className:'col-number',render:(_row:SnapshotRow,index:number)=>index+1}]:[]),
    {id:'name',label:admin?dashboardProjectLabels.name:'Nama proyek',className:'col-project',sortable:true,render:row=><><button type="button" className="table-link" onClick={()=>openDetail(row)}>{source(row,2)}</button>{isNativeDashboardRow(row)&&<small className="block muted">Belum tercakup laporan</small>}</>},
    {id:'code',label:'Nomor proyek',sortable:true,render:row=>row.project_code},
    {id:'customer',label:admin?dashboardProjectLabels.customer:'Pelanggan',className:'col-customer',sortable:true,render:row=>source(row,4)},
    {id:'division',label:admin?dashboardProjectLabels.division:'Divisi',sortable:true,render:row=>source(row,5)},
    {id:'pillar',label:'Pilar',className:'col-pillar',sortable:true,render:row=>snapshotPillarValue(row.source_values[6])??source(row,6)},
    {id:'subpillar',label:'Subpilar',sortable:true,render:row=>source(row,7)},
    {id:'start',label:'Periode awal',sortable:true,render:row=>snapshotDateLabel(row.source_values[8],admin,admin)},
    {id:'end',label:'Periode akhir',className:'col-end',sortable:true,render:row=>snapshotDateLabel(row.source_values[9],admin,admin)},
    {id:'contract',label:'Kontrak porsi'+(year?' '+year:''),className:'col-portfolio-amount',sortable:true,render:row=><SnapshotMoney dashboard whole={admin} value={row.contract_amount}/>},
    ...(admin?[adminActual]:[]),
    ...invoiceMonths.map((label,index)=>({id:'invoice-'+index,label,className:'col-portfolio-amount',sortable:true,
      render:(row:SnapshotRow)=><SnapshotMoney dashboard whole={admin} value={row.monthly_amounts[index]}/> })),
    {id:'status',label:'Status',className:'col-status',sortable:true,render:row=>{const status=snapshotOperationalCategory('status',row.source_values[24]);return <Pill dot tone={status==='Aktif'?'green':'neutral'}>{status}</Pill>}},
    ...(admin?[{id:'operational-status',label:'Stat Opr',sortable:true,render:(row:SnapshotRow)=>row.operational_status??'-'}]:[]),
    {id:'billing',label:admin?dashboardProjectLabels.billing:'Penagihan',sortable:true,render:row=>(admin?snapshotDashboardCategory:snapshotOperationalCategory)('billing',row.source_values[25])},
    {id:'docs',label:admin?'Dok.':'Dokumen',sortable:true,render:row=>(admin?snapshotDashboardCategory:snapshotOperationalCategory)('docs',row.source_values[26])},
    {id:'sales',label:'Sales',sortable:true,render:row=>source(row,27)},
    {id:'pm',label:'Project Manager',sortable:true,render:row=>source(row,28)},
    {id:'owner',label:admin?dashboardProjectLabels.owner:'Department pemegang proyek',sortable:true,render:row=>snapshotOwnerDepartment(row)||'—'},
    {id:'conclusion',label:'Usia',sortable:true,render:row=><span className={snapshotConclusionClass(snapshotProjectAge(row))}>{snapshotProjectAge(row)==='Kosong'?'—':snapshotProjectAge(row)}</span>},
    ...(admin?[adminRisk]:[]),
    {id:'contract-note',label:'Catatan SPK / PKS',className:'col-portfolio-note',sortable:true,render:row=>source(row,33)},
    {id:'last-week',label:'Keterangan Minggu Lalu',className:'col-portfolio-note',sortable:true,render:row=>note(row,true)},
    {id:'note',label:'Keterangan Saat Ini',className:'col-portfolio-note',sortable:true,render:row=>note(row,false)},
    {id:'detail',label:'Aksi',className:admin?'col-table-actions':undefined,render:row=><div className="row-actions">
      {row.project_id&&weeklyReportAvailable?.(row.project_id)?<WeeklyReportLink id={row.project_id} name={source(row,2)}/>:
      <Button type="button" className="icon-button" onClick={event=>{event.stopPropagation();openDetail(row)}} aria-label={'Detail proyek '+row.project_code} title="Detail proyek"><Eye size={17} aria-hidden="true"/></Button>}
      {archiveProject&&row.project_id&&linkedAvailable(row)&&<Button type="button" className="icon-button" onClick={event=>{event.stopPropagation();archiveProject(row.project_id!)}} aria-label={'Arsipkan '+source(row,2)} title="Arsipkan proyek"><Archive size={16} aria-hidden="true"/></Button>}
    </div>},
  ];
}
