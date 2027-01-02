import {Card as UiCard,CardContent as UiCardContent,DialogContent as UiDialogContent,DialogFooter as UiDialogFooter,CardHeader as UiCardHeader} from './restyle-components';
import {useEffect,useMemo,useState} from 'react';
import './corporate-year-control.css';
import {api,Button,DataTable,Dialog,ErrorBox} from './ui';
import {dashboardRupiah} from '../../../packages/shared/money-display';
import {months,type VersionedCorporateTarget,type PortfolioTargetInfo} from '../../../packages/shared/corporate-target';
import {snapshotTotal,type SnapshotHeader,type SnapshotReport} from '../../../packages/shared/portfolio-snapshot';

const periodName=(period:SnapshotHeader)=>months[period.month-1]+' '+period.year+' (r'+period.revision+')';
export function reportForYear(periods:SnapshotHeader[],year:number){
 return periods.find(p=>p.year===year&&p.is_active)??periods.filter(p=>p.year===year).sort((a,b)=>b.month-a.month||b.revision-a.revision)[0];
}
export function CorporateYearControl({periods,displayedYear,selected,onApply,requestedYear}:{periods:SnapshotHeader[];displayedYear:number|undefined;selected:SnapshotHeader|undefined;onApply:(year:number,period?:SnapshotHeader)=>void;requestedYear?:{year:number;request:number}}){
 const [open,setOpen]=useState(false),[targets,setTargets]=useState<VersionedCorporateTarget[]>();
 const [candidate,setCandidate]=useState<number>();
 const [preview,setPreview]=useState<{id:string;report:SnapshotReport}>();
 const [error,setError]=useState(''),[previewError,setPreviewError]=useState('');
 useEffect(()=>{if(requestedYear){setCandidate(requestedYear.year);setOpen(true)}},[requestedYear]);
 const active=periods.find(p=>p.is_active);
 const years=useMemo(()=>Array.from(new Set([...periods.map(p=>p.year),...(targets??[]).map(t=>t.year)])).sort((a,b)=>b-a),[periods,targets]);
 const candidatePeriod=candidate===undefined?undefined:reportForYear(periods,candidate);
 const candidateTarget=targets?.find(t=>t.year===candidate);
 const candidateReport=preview?.id===candidatePeriod?.id?preview?.report:undefined;
 useEffect(()=>{
  if(!open)return;
  let live=true;setTargets(undefined);setError('');
  api<VersionedCorporateTarget[]>('/workspace/corporate-targets').then(rows=>{
   if(live){setTargets(rows);setCandidate(old=>old??displayedYear??active?.year??rows[0]?.year??periods[0]?.year)}
  }).catch(e=>{if(live)setError(e.message)});
  return ()=>{live=false};
 },[open]);
 useEffect(()=>{
  setPreview(undefined);setPreviewError('');
  if(!open||!candidatePeriod)return;
  let live=true;const p=candidatePeriod;
  api<SnapshotReport>('/projects/portfolio-snapshot?year='+p.year+'&month='+p.month+'&revision='+p.revision).then(report=>{
   if(live){if(report.snapshot?.id!==p.id){setPreviewError('Periode laporan berubah. Buka ulang pratinjau.');return}setPreview({id:p.id,report})}
  }).catch(e=>{if(live)setPreviewError(e.message)});
  return ()=>{live=false};
 },[open,candidatePeriod?.id]);
 const ready=Boolean(targets&&candidate!==undefined&&(candidatePeriod?candidateReport&&!previewError:candidateTarget));
 const status=selected?(selected.is_active?'Laporan aktif':'Histori'):'Persiapan / belum ada laporan';
 return <UiCard layout="existing" className="panel padded corporate-year-control" aria-label="Pengaturan tahun korporat">
   <UiCardContent layout="existing"><div><small className="muted">Tahun yang ditinjau</small><h3>{displayedYear??'Belum dipilih'} <span className="muted corporate-year-status">{status}</span></h3><small>{active?'Publikasi aktif: '+periodName(active):'Belum ada publikasi aktif'}</small></div>
   <Button type="button" className="button" onClick={()=>{setCandidate(displayedYear??active?.year);setOpen(true)}}>Ubah tahun</Button>
   {open&&<Dialog title="Pratinjau tahun korporat" className="project-modal" restoreFocus close={()=>setOpen(false)}>
     <UiDialogContent className="fields">
       <p className="muted">Pilihan tahun disimpan untuk persiapan di Master pada browser ini. Dashboard tetap mengikuti publikasi laporan aktif; data proyek dan arsip tidak berubah.</p>
       {error?<ErrorBox message={error}/>:!targets?<p role="status">Memuat daftar tahun.</p>:years.length===0?<p>Belum ada target atau laporan.</p>:<>
         <label>Tahun korporat<select data-slot="select" aria-label="Tahun korporat" value={candidate??''} onChange={e=>setCandidate(Number(e.target.value))}>{years.map(y=><option key={y} value={y}>{y} — {reportForYear(periods,y)?.is_active?'Aktif':reportForYear(periods,y)?'Histori':'Persiapan'}</option>)}</select></label>
         <div className="corporate-year-preview" aria-label="Ringkasan pratinjau tahun">
           <div><small>Tahun saat ini → dipilih</small><strong>{displayedYear??'-'} → {candidate??'-'}</strong></div>
           <div><small>Target tahunan (juta Rupiah)</small><strong>{candidateTarget?dashboardRupiah(candidateTarget.amount,true):'Belum ditetapkan'}</strong></div>
           <div><small>Periode laporan</small><strong>{candidatePeriod?periodName(candidatePeriod):'Belum tersedia'}</strong></div>
           <div><small>Jumlah proyek laporan</small><strong>{candidateReport?candidateReport.rows.length:'Belum tersedia'}</strong></div>
           <div><small>Kontrak porsi (juta Rupiah)</small><strong>{candidateReport?dashboardRupiah(snapshotTotal(candidateReport.rows,'contract_amount'),true):'Belum tersedia'}</strong></div>
           <div><small>Realisasi (juta Rupiah)</small><strong>{candidateReport?dashboardRupiah(snapshotTotal(candidateReport.rows,'actual_amount'),true):'Belum tersedia'}</strong></div>
         </div>
         {candidateReport&&<section aria-label={'Pratinjau proyek '+candidate} className="fields"><h3>Daftar proyek laporan {candidate}</h3><DataTable rows={candidateReport.rows} rowKey={row=>String(row.source_row)} empty="Tidak ada proyek pada laporan ini." columns={[
          {id:'code',label:'No. Proyek',sort:row=>row.project_code,render:row=>row.project_code},
          {id:'name',label:'Nama proyek',sort:row=>String(row.source_values[2]??''),render:row=>String(row.source_values[2]??'-')},
          {id:'contract',label:'Kontrak porsi (juta)',render:row=>dashboardRupiah(row.contract_amount,true)},
          {id:'actual',label:'Realisasi (juta)',render:row=>dashboardRupiah(row.actual_amount,true)},
          {id:'status',label:'Status',render:row=>String(row.source_values[24]??'-')},
         ]}/></section>}
         {previewError?<ErrorBox message={previewError}/>:candidatePeriod&&!candidateReport?<p role="status">Memuat pratinjau laporan.</p>:!candidatePeriod?<p className="muted">Mode persiapan: angka dari tahun lain tidak akan disalin. Realisasi dan capaian menunggu publikasi Excel periode {candidate}.</p>:<p className="muted">Data laporan mengikuti periode dan revisi yang ditampilkan.</p>}
       </>}
     </UiDialogContent>
     <UiDialogFooter className="corporate-year-dialog-actions"><Button type="button" className="button" onClick={()=>setOpen(false)}>Batal</Button><Button type="button" className="button primary" disabled={!ready} onClick={()=>{if(ready&&candidate!==undefined){onApply(candidate,candidatePeriod);setOpen(false)}}}>Simpan pilihan tahun</Button></UiDialogFooter>
   </Dialog>}</UiCardContent>
 </UiCard>;
}
export function CorporateYearPlanning({year,target}:{year:number;target:PortfolioTargetInfo|undefined}){
 const annual=target?.period.year===year?target.target:undefined;
 return <UiCard layout="existing" className="panel padded corporate-year-planning" aria-label={'Persiapan tahun '+year}>
   <UiCardHeader as="h2" layout="existing">Ringkasan {year} — Persiapan</UiCardHeader><UiCardContent layout="existing"><p>Target dapat ditampilkan. Laporan realisasi untuk {year} belum dipublikasikan. Impor dan konfirmasi workbook tahun yang sesuai melalui Master Proyek sebelum menggunakan angka realisasi.</p>
   <div className="corporate-year-preview">
     <div><small>Target {year} (juta Rupiah)</small><strong>{annual?dashboardRupiah(annual.amount,true):target?'Belum ditetapkan':'Memuat target…'}</strong></div>
     {['Kontrak porsi '+year,'Realisasi '+year,'Total proyek laporan','Capaian target'].map(label=><div key={label}><small>{label}</small><strong>Belum tersedia</strong></div>)}
   </div></UiCardContent>
 </UiCard>;
}
