import {Eye, FileText, Archive} from 'lucide-react';

import {snapshotConclusion,snapshotOperationalCategory,snapshotOwnerDepartment,snapshotPillarValue,type SnapshotRow} from '../../../packages/shared/portfolio-snapshot';
import {snapshotDateLabel} from '../../../packages/shared/snapshot-table';
import {isNativeDashboardRow} from '../../../packages/shared/snapshot-dashboard';
import {SnapshotMoney} from './snapshot-money';
import {Button,Pill,type Column} from './ui';

type SnapshotTableOptions={
  openDetail:(row:SnapshotRow)=>void;

  linkedAvailable:(row:SnapshotRow)=>boolean;
  archiveProject?:(id:string)=>void;
  weeklyReportAvailable?:(id:string)=>boolean;
  year?:number;
};
const source=(row:SnapshotRow,index:number)=>String(row.source_values[index]??'').trim()||'—';
const invoiceMonths=['Jan','Feb','Mar','Apr','Mei','Jun','Jul','Agu','Sep','Okt','Nov','Des'];
const note=(row:SnapshotRow,previous:boolean)=>previous
  ?row.source_values.length>32?source(row,31):'—'
  :source(row,row.source_values.length>32?32:31);

// Sorting is controlled by the caller so exports and drawer navigation use the
// same complete ordered rows, independently of pagination or hidden columns.
export function WeeklyReportLink({id,name}:{id:string;name:string}){
  return <a className="icon-button" target="_blank" rel="noopener" href={'#operations/'+encodeURIComponent(id)+'/report'}
    title="Buka laporan mingguan di Operasional" aria-label={'Buka laporan mingguan di Operasional · '+name} onClick={event=>event.stopPropagation()}><Eye size={17} aria-hidden="true"/></a>;
}

export function snapshotTableColumns({openDetail,linkedAvailable,archiveProject,weeklyReportAvailable,year}:SnapshotTableOptions):Column<SnapshotRow>[] {
  return [
    {id:'name',label:'Nama proyek',className:'col-project',sortable:true,render:row=><><button type="button" className="table-link" onClick={()=>openDetail(row)}>{source(row,2)}</button>{isNativeDashboardRow(row)&&<small className="block muted">Belum tercakup laporan</small>}</>},
    {id:'code',label:'Nomor proyek',sortable:true,render:row=>row.project_code},
    {id:'alias',label:'Alias',sortable:true,render:row=>source(row,3)},
    {id:'customer',label:'Pelanggan',className:'col-customer',sortable:true,render:row=>source(row,4)},
    {id:'division',label:'Divisi',sortable:true,render:row=>source(row,5)},
    {id:'pillar',label:'Pilar',className:'col-pillar',sortable:true,render:row=>snapshotPillarValue(row.source_values[6])??source(row,6)},
    {id:'subpillar',label:'Subpilar',sortable:true,render:row=>source(row,7)},
    {id:'start',label:'Periode awal',sortable:true,render:row=>snapshotDateLabel(row.source_values[8])},
    {id:'end',label:'Periode akhir',className:'col-end',sortable:true,render:row=>snapshotDateLabel(row.source_values[9])},
    {id:'contract',label:'Kontrak porsi'+(year?' '+year:''),className:'col-portfolio-amount',sortable:true,render:row=><SnapshotMoney dashboard value={row.contract_amount}/>},
    ...invoiceMonths.map((label,index)=>({id:'invoice-'+index,label,className:'col-portfolio-amount',sortable:true,
      render:(row:SnapshotRow)=><SnapshotMoney dashboard value={row.monthly_amounts[index]}/> })),
    {id:'status',label:'Status',className:'col-status',sortable:true,render:row=>{const status=snapshotOperationalCategory('status',row.source_values[24]);return <Pill dot tone={status==='Aktif'?'green':'neutral'}>{status}</Pill>}},
    {id:'billing',label:'Penagihan',sortable:true,render:row=>snapshotOperationalCategory('billing',row.source_values[25])},
    {id:'docs',label:'Dokumen',sortable:true,render:row=>snapshotOperationalCategory('docs',row.source_values[26])},
    {id:'sales',label:'Sales',sortable:true,render:row=>source(row,27)},
    {id:'pm',label:'Project Manager',sortable:true,render:row=>source(row,28)},
    {id:'owner',label:'Department pemegang proyek',sortable:true,render:row=>snapshotOwnerDepartment(row)||'—'},
    {id:'conclusion',label:'Conclusion',sortable:true,render:row=>isNativeDashboardRow(row)?'—':snapshotConclusion(row.source_values[30])},
    {id:'contract-note',label:'Catatan SPK / PKS',className:'col-portfolio-note',sortable:true,render:row=>source(row,33)},
    {id:'last-week',label:'Keterangan Minggu Lalu',className:'col-portfolio-note',sortable:true,render:row=>note(row,true)},
    {id:'note',label:'Keterangan Saat Ini',className:'col-portfolio-note',sortable:true,render:row=>note(row,false)},
    {id:'detail',label:'Aksi',render:row=><div className="row-actions">
      {row.project_id&&weeklyReportAvailable?.(row.project_id)&&<WeeklyReportLink id={row.project_id} name={source(row,2)}/>}
      <Button type="button" className="icon-button" onClick={event=>{event.stopPropagation();openDetail(row)}} aria-label={'Detail proyek '+row.project_code} title="Detail proyek"><FileText size={16} aria-hidden="true"/></Button>
      {archiveProject&&row.project_id&&linkedAvailable(row)&&<Button type="button" className="icon-button" onClick={event=>{event.stopPropagation();archiveProject(row.project_id!)}} aria-label={'Arsipkan '+source(row,2)} title="Arsipkan proyek"><Archive size={16} aria-hidden="true"/></Button>}
    </div>},
  ];
}
