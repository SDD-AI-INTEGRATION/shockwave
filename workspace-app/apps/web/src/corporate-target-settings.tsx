import {Card as UiCard,CardHeader as UiCardHeader,CardContent as UiCardContent,DialogContent as UiDialogContent,DialogFooter as UiDialogFooter} from './restyle-components';
import { Eye, FileUp, Pencil, Plus } from 'lucide-react';
import { lazy, Suspense, useEffect, useState, type FormEvent } from 'react';
import { corporateTargetSchema, cumulativeTarget, months, type VersionedCorporateTarget as CorporateTarget, type PortfolioTargetInfo } from '../../../packages/shared/corporate-target';
import { formatMoneyNumber, parseRupiahInput } from '../../../packages/shared/money';
import type {SnapshotHeader} from '../../../packages/shared/portfolio-snapshot';
import {CorporateYearControl,CorporateYearPlanning,reportForYear} from './corporate-year-control';
import { FormField, TextInput } from './form-controls';
import { SettingsSearch } from './settings-search';
import { api, Button, DataTable, Dialog, ErrorBox, PendingButton } from './ui';
import {dashboardRupiah,rupiahJuta} from '../../../packages/shared/money-display';

const YearSnapshotImport=lazy(()=>import('./portfolio-snapshot').then(module=>({default:module.SnapshotImport})));
export function CorporateTargetSettings({notify,canEdit,userId,onPublished}:{notify:(message:string)=>void;canEdit:boolean;userId?:string;onPublished?:()=>void}){
  const [targets,setTargets]=useState<CorporateTarget[]>();
  const [periods,setPeriods]=useState<SnapshotHeader[]>();
  const [requestedYear,setRequestedYear]=useState<{year:number;request:number}>();
  const [importYear,setImportYear]=useState<number>();
  const [periodAttempt,setPeriodAttempt]=useState(0);
  const storageKey=userId?'shockwave:corporate-year-preparation:'+userId:undefined;
  const [chosenYear,setChosenYear]=useState<number|undefined>(()=>{
    if(!canEdit||!storageKey)return undefined;
    try{const raw=localStorage.getItem(storageKey);const year=Number(raw);return raw&&Number.isInteger(year)&&year>=2000&&year<=2099?year:undefined}catch{return undefined}
  });
  const [editing,setEditing]=useState<CorporateTarget|null>();
  const [error,setError]=useState('');
  const [query,setQuery]=useState('');
  const load=()=>api<CorporateTarget[]>('/workspace/corporate-targets').then(setTargets).catch(e=>setError(e.message));
  useEffect(()=>{void load()},[]);
  useEffect(()=>{
    if(!canEdit)return;
    let live=true;api<SnapshotHeader[]>('/projects/portfolio-periods').then(rows=>{if(live)setPeriods(rows)}).catch(()=>{if(live)setPeriods(undefined)});
    return ()=>{live=false};
  },[canEdit,periodAttempt]);
  const displayedYear=chosenYear!==undefined&&(targets?.some(t=>t.year===chosenYear)||periods?.some(p=>p.year===chosenYear))?chosenYear:periods?.find(p=>p.is_active)?.year??targets?.[0]?.year;
  const displayedPeriod=displayedYear!==undefined&&periods?reportForYear(periods,displayedYear):undefined;
  const displayedTarget=targets?.find(t=>t.year===displayedYear);
  const yearQuery=query.trim();
  const rows=targets?.filter(target=>String(target.year).includes(yearQuery));
  return <UiCard layout="existing" className="panel workspace-master" aria-label="Target korporat">
    <UiCardHeader as="div" layout="existing" className="table-heading spaced split">
      <h2>Target korporat</h2>
      {canEdit&&<Button type="button" className="button primary" disabled={!targets} onClick={()=>setEditing(null)}>
        <Plus size={16} aria-hidden="true"/> Tambah Tahun
      </Button>}
    </UiCardHeader>
    <UiCardContent layout="existing">{canEdit&&<p className="muted padded">Menyimpan target atau pilihan tahun persiapan tidak mengganti laporan aktif. Dashboard baru mengikuti tahun berikutnya setelah publikasi workbook yang sesuai.</p>}
    {canEdit&&periods&&targets&&<div className="corporate-year-master"><CorporateYearControl periods={periods} displayedYear={displayedYear} selected={displayedPeriod} requestedYear={requestedYear} onApply={year=>{setChosenYear(year);try{if(storageKey)localStorage.setItem(storageKey,String(year))}catch{notify('Pilihan tahun berlaku selama halaman ini terbuka.');return}notify('Pilihan tahun persiapan disimpan.')}}/>
      {displayedYear!==undefined&&!displayedPeriod&&<CorporateYearPlanning year={displayedYear} target={{period:{year:displayedYear,month:12},target:displayedTarget??null}}/>}
    </div>}
    <div className="standard-table-toolbar"><SettingsSearch label="Cari tahun" placeholder="Cari tahun" value={query} change={setQuery} count={rows?.length??0} total={targets?.length??0}/></div>
    {error&&<div className="padded"><ErrorBox message={error}/>
      <Button type="button" className="button" onClick={()=>{setError('');void load()}}>Coba lagi</Button>
    </div>}
    {!targets&&!error&&<p className="muted padded" role="status">Memuat target korporat…</p>}
    {rows&&<DataTable rows={rows} rowKey={target=>String(target.year)} searchKey={yearQuery}
      empty={yearQuery?'Tidak ada tahun yang cocok.':'Belum ada target korporat.'} columns={[
        {id:'year',label:'Tahun',sort:target=>target.year,render:target=><strong>{target.year}</strong>},
        ...(canEdit?[{id:'report-status',label:'Status laporan',render:(target:CorporateTarget)=>periods?periods.some(p=>p.year===target.year&&p.is_active)?'Aktif':periods.some(p=>p.year===target.year)?'Historis':'Persiapan':'Belum diketahui'}]:[]),
        {id:'amount',label:'Target tahunan',sort:target=>target.amount,render:target=>rupiahJuta(target.amount)},
        ...[0,1,2,3].map(i=>({id:'quarter-'+i,label:'Q'+(i+1),sort:(target:CorporateTarget)=>target.amount*target.weights[i]/100,render:(target:CorporateTarget)=><>
          {rupiahJuta(target.amount*target.weights[i]/100)}
          <small className="block muted">{target.weights[i].toLocaleString('id-ID')}%</small>
        </>})),
        ...(canEdit?[{id:'actions',label:'Tindakan',className:'corporate-target-action-column',render:(target:CorporateTarget)=><div className="row-actions">
          <Button type="button" className="icon-button" aria-label={'Ubah target '+target.year} title="Ubah target" onClick={()=>setEditing(target)}>
            <Pencil size={16} aria-hidden="true"/>
          </Button>
          <Button type="button" className="icon-button" disabled={!periods} aria-label={'Pratinjau laporan '+target.year} title="Pratinjau laporan" onClick={()=>setRequestedYear(old=>({year:target.year,request:(old?.request??0)+1}))}><Eye size={16} aria-hidden="true"/></Button>
          <Button type="button" className="icon-button" disabled={!periods} aria-label={'Impor laporan '+target.year} title="Impor dan konfirmasi laporan" onClick={()=>setImportYear(target.year)}><FileUp size={16} aria-hidden="true"/></Button>
        </div>}]:[]),
      ]}/>}
    {canEdit&&periods&&importYear!==undefined&&<Suspense fallback={<p role="status">Memuat dialog impor.</p>}><YearSnapshotImport periods={periods} expectedYear={importYear} close={()=>setImportYear(undefined)} saved={()=>{setImportYear(undefined);setPeriodAttempt(v=>v+1);onPublished?.();notify('Laporan dipublikasikan. Dashboard mengikuti periode aktif.')}}/></Suspense>}
    {canEdit&&editing!==undefined&&<TargetForm entry={editing} close={()=>setEditing(undefined)} saved={entries=>{
      setTargets(entries);setEditing(undefined);notify('Target korporat disimpan.');
    }}/>}</UiCardContent>
  </UiCard>;
}

function TargetForm({entry,close,saved}:{entry:CorporateTarget|null;close:()=>void;saved:(entries:CorporateTarget[])=>void}){
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  async function submit(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    if(busy)return;
    const fields=new FormData(event.currentTarget);
    const weight=(name:string)=>Number(String(fields.get(name)??'').trim().replace(',','.'));
    const rawAmount=String(fields.get('amount')??'').trim();
    const target=corporateTargetSchema.safeParse({
      year:entry?.year??Number(fields.get('year')),amount:/^(?:\d+|\d{1,3}(?:\.\d{3})+)$/.test(rawAmount)?parseRupiahInput(rawAmount):null,
      weights:[0,1,2,3].map(i=>weight('quarter-'+i)),
      monthly:entry?.monthly,
    });
    if(!target.success){
      setError('Isi target tahunan dalam rupiah. Total bobot Q1–Q4 harus 100%.');
      return;
    }
    setBusy(true);setError('');
    try{saved(await api<CorporateTarget[]>('/workspace/corporate-targets','PUT',{target:target.data,editing:Boolean(entry),...(entry?{version:entry.version}:{})}))}
    catch(e){setError((e as Error).message)}
    finally{setBusy(false)}
  }
  return <Dialog restoreFocus title={entry?'Ubah target '+entry.year:'Tambah Target Korporat'} close={()=>{if(!busy)close()}}>
    <form onSubmit={submit}>
      <UiDialogContent className="fields">
        <div className="field-grid">
          <FormField label="Tahun" required><TextInput name="year" placeholder="Contoh: 2027" type="number" min={2000} max={2099} required defaultValue={entry?.year} readOnly={Boolean(entry)} disabled={busy}/></FormField>
          <FormField label="Target tahunan (Rp)" required><TextInput name="amount" placeholder="Contoh: 100.000.000" inputMode="numeric" required defaultValue={entry?formatMoneyNumber(entry.amount):''} disabled={busy}/></FormField>
        </div>
        <div className="field-grid">{[0,1,2,3].map(i=><FormField label={'Bobot Q'+(i+1)+' (%)'} required key={i}>
          <TextInput name={'quarter-'+i} placeholder="Contoh: 25" inputMode="decimal" required defaultValue={entry?String(entry.weights[i]).replace('.',','):''} disabled={busy}/>
        </FormField>)}</div>
        {error&&<ErrorBox message={error}/>}
      </UiDialogContent>
      <UiDialogFooter className="">
        <Button type="button" className="button" disabled={busy} onClick={close}>Batal</Button>
        <PendingButton type="submit" className="button primary" pending={busy?'Menyimpan…':undefined}>Simpan</PendingButton>
      </UiDialogFooter>
    </form>
  </Dialog>;
}

export function CorporateTargetSummary({whole=false}:{whole?:boolean}){
  const [targets,setTargets]=useState<CorporateTarget[]>();
  const [year,setYear]=useState<number>();
  const [month,setMonth]=useState(12);
  const [report,setReport]=useState<PortfolioTargetInfo>();
  const [error,setError]=useState('');
  const [attempt,setAttempt]=useState(0);
  useEffect(()=>{
    let live=true;setError('');
    api<CorporateTarget[]>('/workspace/corporate-targets').then(rows=>{if(live){setTargets(rows);setYear(previous=>rows.some(t=>t.year===previous)?previous:rows[0]?.year)}}).catch(e=>{if(live)setError(e.message)});
    return ()=>{live=false};
  },[attempt]);
  useEffect(()=>{
    setReport(undefined);
    if(year===undefined)return;
    let live=true;
    api<PortfolioTargetInfo>('/projects/portfolio-target?year='+year+'&month='+month).then(value=>{if(live)setReport(value)}).catch(e=>{if(live)setError(e.message)});
    return ()=>{live=false};
  },[year,month,attempt]);
  return <UiCard layout="existing" className="panel padded" aria-label="Target pendapatan korporat">
    <UiCardHeader as="h2" layout="existing">Target pendapatan korporat</UiCardHeader>
    <UiCardContent layout="existing">{error?<><ErrorBox message={error}/><Button onClick={()=>setAttempt(v=>v+1)}>Coba lagi</Button></>:!targets?<p role="status">Memuat target…</p>:targets.length===0?<p className="muted">Belum ada target korporat yang ditetapkan.</p>:<>
      <div className="field-grid">
        <FormField label="Tahun target"><select data-slot="select" aria-label="Tahun target" value={year??''} onChange={e=>setYear(Number(e.target.value))}>{targets.map(t=><option key={t.year} value={t.year}>{t.year}</option>)}</select></FormField>
        <FormField label="Bulan target"><select data-slot="select" aria-label="Bulan target" value={month} onChange={e=>setMonth(Number(e.target.value))}>{months.map((m,i)=><option key={m} value={i+1}>{m}</option>)}</select></FormField>
      </div>
      {report?.target&&report.period.year===year&&report.period.month===month?<><div className="field-grid"><div><small>Target tahunan</small><p><strong>{dashboardRupiah(report.target.amount,whole)}</strong></p></div><div><small>Target kumulatif s.d. {months[month-1]} {year}</small><p><strong>{dashboardRupiah(cumulativeTarget(report.target,month),whole)}</strong></p></div></div><p className="muted">Skala 10⁶</p></>:report?<p>Target tidak tersedia.</p>:<p role="status">Memuat target periode…</p>}
      <small className="muted">Periode target dipilih manual, bukan cutoff laporan realisasi.</small>
    </>}</UiCardContent>
  </UiCard>;
}
