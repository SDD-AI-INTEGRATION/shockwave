import {months} from '../../../packages/shared/corporate-target';
import {snapshotConclusion,snapshotOperationalCategory,snapshotOwnerLabel,snapshotPillarValue,snapshotForecast,type SnapshotRow} from '../../../packages/shared/portfolio-snapshot';
import {snapshotDateLabel} from '../../../packages/shared/snapshot-table';
import {isNativeDashboardRow} from '../../../packages/shared/snapshot-dashboard';
import {SnapshotMoney} from './snapshot-money';
import {rupiahJuta} from '../../../packages/shared/money-display';
import {Button,type Column} from './ui';

type SnapshotTableOptions={
  openDetail:(row:SnapshotRow)=>void;
  openWorkbook:(row:SnapshotRow)=>void;
  linkedAvailable:(row:SnapshotRow)=>boolean;
  archiveProject?:(id:string)=>void;
  cutoff:number;
};
const source=(row:SnapshotRow,index:number)=>String(row.source_values[index]??'').trim()||'—';
const note=(row:SnapshotRow,previous:boolean)=>previous
  ?row.source_values.length>32?source(row,31):'—'
  :source(row,row.source_values.length>32?32:31);

// Sorting is controlled by the caller so exports and drawer navigation use the
// same complete ordered rows, independently of pagination or hidden columns.
export function snapshotTableColumns({openDetail,openWorkbook,linkedAvailable,archiveProject,cutoff}:SnapshotTableOptions):Column<SnapshotRow>[] {
  return [
    {id:'number',label:'No',className:'col-number',render:(_,index)=><span className="muted row-number">{index+1}</span>},
    {id:'name',label:'Nama proyek',className:'col-project',sortable:true,render:row=><><button type="button" className="table-link" onClick={()=>openDetail(row)}>{source(row,2)}</button>{isNativeDashboardRow(row)&&<small className="block muted">Belum tercakup laporan</small>}</>},
    {id:'code',label:'Nomor proyek',sortable:true,render:row=>row.project_code},
    {id:'alias',label:'Alias',sortable:true,render:row=>source(row,3)},
    {id:'customer',label:'Pelanggan',className:'col-customer',sortable:true,render:row=>source(row,4)},
    {id:'division',label:'Divisi',sortable:true,render:row=>source(row,5)},
    {id:'pillar',label:'Pilar',className:'col-pillar',sortable:true,render:row=>snapshotPillarValue(row.source_values[6])??source(row,6)},
    {id:'subpillar',label:'Subpilar',sortable:true,render:row=>source(row,7)},
    {id:'start',label:'Periode awal',sortable:true,render:row=>snapshotDateLabel(row.source_values[8])},
    {id:'end',label:'Periode akhir',className:'col-end',sortable:true,render:row=>snapshotDateLabel(row.source_values[9])},
    {id:'contract',label:'Kontrak porsi (Rp juta)',className:'col-portfolio-amount',sortable:true,render:row=><SnapshotMoney value={row.contract_amount}/>},
    {id:'actual',label:'Realisasi workbook (Rp juta)',className:'col-portfolio-amount',sortable:true,render:row=><SnapshotMoney value={row.actual_amount}/>},
    {id:'revenue',label:'Realisasi & prognosa (Rp juta)',className:'col-revenue',sortable:true,render:row=>{const future=snapshotForecast([row],cutoff);return <div className="row-revenue"><div><strong><SnapshotMoney value={row.actual_amount}/></strong></div><small>Prognosa {rupiahJuta(future)}</small></div>;}},
    ...months.map((month,index)=>({id:'invoice-'+index,label:month,className:'col-portfolio-amount',sortable:true,render:(row:SnapshotRow)=><SnapshotMoney value={row.monthly_amounts[index]??null}/>})),
    {id:'status',label:'Status proyek',className:'col-status',sortable:true,render:row=>snapshotOperationalCategory('status',row.source_values[24])},
    {id:'billing',label:'Penagihan',sortable:true,render:row=>snapshotOperationalCategory('billing',row.source_values[25])},
    {id:'docs',label:'Dokumen',sortable:true,render:row=>snapshotOperationalCategory('docs',row.source_values[26])},
    {id:'sales',label:'Sales',sortable:true,render:row=>source(row,27)},
    {id:'pm',label:'PM',sortable:true,render:row=>source(row,28)},
    {id:'owner',label:'Unit',sortable:true,render:row=>snapshotOwnerLabel(row.source_values[29])||'—'},
    {id:'conclusion',label:'Conclusion',sortable:true,render:row=>isNativeDashboardRow(row)?'—':snapshotConclusion(row.source_values[30])},
    {id:'contract-note',label:'Catatan SPK / PKS',className:'col-portfolio-note',sortable:true,render:row=>source(row,33)},
    {id:'last-week',label:'Keterangan Minggu Lalu',className:'col-portfolio-note',sortable:true,render:row=>note(row,true)},
    {id:'note',label:'Keterangan Saat Ini',className:'col-portfolio-note',sortable:true,render:row=>note(row,false)},
    {id:'paid',label:'Termin dibayar s.d. cutoff (data saat ini)',className:'col-portfolio-amount',sortable:true,render:row=><SnapshotMoney value={row.paid_through_cutoff}/>},
    {id:'pm-unit',label:'Unit PM (master saat ini)',sortable:true,render:row=>row.pm_unit?row.pm_unit.name+' ('+row.pm_unit.code+')':'—'},
    {id:'link',label:'Relasi operasional',render:row=>isNativeDashboardRow(row)?'Belum tercakup laporan':row.project_id?(linkedAvailable(row)?'Terhubung':'Tidak tersedia'):row.link_state==='unavailable'?'Tidak tersedia':'Belum terhubung'},
    {id:'detail',label:'Tindakan',render:row=><div className="heading-actions">
      <Button type="button" className="button compact" onClick={()=>openDetail(row)} aria-label={'Detail proyek '+row.project_code}>Detail proyek</Button>
      {!isNativeDashboardRow(row)&&linkedAvailable(row)&&<Button type="button" className="button compact" onClick={()=>openWorkbook(row)} aria-label={'Lihat workbook '+row.project_code}>Lihat workbook</Button>}
      {archiveProject&&row.project_id&&linkedAvailable(row)&&<Button type="button" className="button compact" onClick={()=>archiveProject(row.project_id!)} aria-label={'Hapus '+source(row,2)}>Hapus</Button>}
    </div>},
  ];
}
