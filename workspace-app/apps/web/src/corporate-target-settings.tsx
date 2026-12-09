import { Pencil, Plus, Search } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { corporateTargetSchema, cumulativeTarget, months, type VersionedCorporateTarget as CorporateTarget, type PortfolioTargetInfo } from '../../../packages/shared/corporate-target';
import { formatMoneyNumber, parseRupiahInput } from '../../../packages/shared/money';
import { FormField, TextInput } from './form-controls';
import { api, Button, DataTable, Dialog, ErrorBox, PendingButton, rupiah } from './ui';

export function CorporateTargetSettings({notify,canEdit}:{notify:(message:string)=>void;canEdit:boolean}){
  const [targets,setTargets]=useState<CorporateTarget[]>();
  const [editing,setEditing]=useState<CorporateTarget|null>();
  const [error,setError]=useState('');
  const [query,setQuery]=useState('');
  const load=()=>api<CorporateTarget[]>('/workspace/corporate-targets').then(setTargets).catch(e=>setError(e.message));
  useEffect(()=>{void load()},[]);
  const yearQuery=query.trim();
  const rows=targets?.filter(target=>String(target.year).includes(yearQuery));
  return <section className="panel workspace-master" aria-label="Target korporat">
    <div className="table-heading spaced split">
      <h2>Target korporat</h2>
      {canEdit&&<Button type="button" className="button primary" disabled={!targets} onClick={()=>setEditing(null)}>
        <Plus size={16} aria-hidden="true"/> Tambah tahun
      </Button>}
    </div>
    <div className="table-toolbar">
      <div className="search-box"><Search size={16} aria-hidden="true"/>
        <TextInput type="search" inputMode="numeric" aria-label="Cari tahun" placeholder="Cari tahun" value={query}
          onChange={event=>setQuery(event.target.value)}/>
      </div>
    </div>
    {error&&<div className="padded"><ErrorBox message={error}/>
      <Button type="button" className="button" onClick={()=>{setError('');void load()}}>Coba lagi</Button>
    </div>}
    {!targets&&!error&&<p className="muted padded" role="status">Memuat target korporat…</p>}
    {rows&&<DataTable rows={rows} rowKey={target=>String(target.year)} searchKey={yearQuery} paginate={false}
      empty={yearQuery?'Tidak ada tahun yang cocok.':'Belum ada target korporat.'} columns={[
        {id:'year',label:'Tahun',sort:target=>target.year,render:target=><strong>{target.year}</strong>},
        {id:'amount',label:'Target tahunan',render:target=>rupiah(target.amount)},
        ...[0,1,2,3].map(i=>({id:'quarter-'+i,label:'Q'+(i+1),render:(target:CorporateTarget)=><>
          {rupiah(target.amount*target.weights[i]/100)}
          <small className="block muted">{target.weights[i].toLocaleString('id-ID')}%</small>
        </>})),
        ...(canEdit?[{id:'actions',label:'Tindakan',render:(target:CorporateTarget)=><div className="row-actions">
          <Button type="button" className="icon-button" aria-label={'Ubah target '+target.year} title="Ubah target" onClick={()=>setEditing(target)}>
            <Pencil size={16} aria-hidden="true"/>
          </Button>
        </div>}]:[]),
      ]}/>}
    {canEdit&&editing!==undefined&&<TargetForm entry={editing} close={()=>setEditing(undefined)} saved={entries=>{
      setTargets(entries);setEditing(undefined);notify('Target korporat disimpan.');
    }}/>}
  </section>;
}

function TargetForm({entry,close,saved}:{entry:CorporateTarget|null;close:()=>void;saved:(entries:CorporateTarget[])=>void}){
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [customMonthly,setCustomMonthly]=useState(Boolean(entry?.monthly));
  async function submit(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    if(busy)return;
    const fields=new FormData(event.currentTarget);
    const weight=(name:string)=>Number(String(fields.get(name)??'').trim().replace(',','.'));
    const rawAmount=String(fields.get('amount')??'').trim();
    const target=corporateTargetSchema.safeParse({
      year:entry?.year??Number(fields.get('year')),amount:/^(?:\d+|\d{1,3}(?:\.\d{3})+)$/.test(rawAmount)?parseRupiahInput(rawAmount):null,
      weights:[0,1,2,3].map(i=>weight('quarter-'+i)),
      monthly:customMonthly?[0,1,2,3].map(q=>[0,1,2].map(m=>weight('month-'+(q*3+m)))):undefined,
    });
    if(!target.success){
      setError('Isi target tahunan dalam rupiah. Total bobot Q1–Q4 dan pembagian bulan pada setiap kuartal harus 100%.');
      return;
    }
    setBusy(true);setError('');
    try{saved(await api<CorporateTarget[]>('/workspace/corporate-targets','PUT',{target:target.data,editing:Boolean(entry),...(entry?{version:entry.version}:{})}))}
    catch(e){setError((e as Error).message)}
    finally{setBusy(false)}
  }
  return <Dialog restoreFocus title={entry?'Ubah target '+entry.year:'Tambah target korporat'} close={()=>{if(!busy)close()}}>
    <form onSubmit={submit}>
      <div className="dialog-content fields">
        <div className="field-grid">
          <FormField label="Tahun" required><TextInput name="year" type="number" min={2000} max={2099} required defaultValue={entry?.year} readOnly={Boolean(entry)} disabled={busy}/></FormField>
          <FormField label="Target tahunan (Rp)" required><TextInput name="amount" inputMode="numeric" required defaultValue={entry?formatMoneyNumber(entry.amount):''} disabled={busy}/></FormField>
        </div>
        <div className="field-grid">{[0,1,2,3].map(i=><FormField label={'Bobot Q'+(i+1)+' (%)'} required key={i}>
          <TextInput name={'quarter-'+i} inputMode="decimal" required defaultValue={entry?String(entry.weights[i]).replace('.',','):''} disabled={busy}/>
        </FormField>)}</div>
        <label><input type="checkbox" checked={customMonthly} onChange={e=>setCustomMonthly(e.target.checked)} disabled={busy}/> Atur bobot bulanan per kuartal</label>
        {customMonthly&&[0,1,2,3].map(q=><fieldset key={q}><legend>Q{q+1} (total 100%)</legend><div className="field-grid">{[0,1,2].map(m=><FormField key={m} label={months[q*3+m]+' (%)'} required><TextInput name={'month-'+(q*3+m)} inputMode="decimal" required disabled={busy} defaultValue={String(entry?.monthly?.[q]?.[m]??[33.33,33.33,33.34][m]).replace('.',',')}/></FormField>)}</div></fieldset>)}
        {error&&<ErrorBox message={error}/>}
      </div>
      <div className="dialog-actions">
        <Button type="button" className="button" disabled={busy} onClick={close}>Batal</Button>
        <PendingButton type="submit" className="button primary" pending={busy?'Menyimpan…':undefined}>Simpan</PendingButton>
      </div>
    </form>
  </Dialog>;
}

export function CorporateTargetSummary(){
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
  return <section className="panel padded" aria-label="Target pendapatan korporat">
    <h2>Target pendapatan korporat</h2>
    {error?<><ErrorBox message={error}/><Button onClick={()=>setAttempt(v=>v+1)}>Coba lagi</Button></>:!targets?<p role="status">Memuat target…</p>:targets.length===0?<p className="muted">Belum ada target korporat yang ditetapkan.</p>:<>
      <div className="field-grid">
        <FormField label="Tahun target"><select aria-label="Tahun target" value={year??''} onChange={e=>setYear(Number(e.target.value))}>{targets.map(t=><option key={t.year} value={t.year}>{t.year}</option>)}</select></FormField>
        <FormField label="Bulan target"><select aria-label="Bulan target" value={month} onChange={e=>setMonth(Number(e.target.value))}>{months.map((m,i)=><option key={m} value={i+1}>{m}</option>)}</select></FormField>
      </div>
      {report?.target&&report.period.year===year&&report.period.month===month?<div className="field-grid"><div><small>Target tahunan</small><p><strong>{rupiah(report.target.amount)}</strong></p></div><div><small>Target kumulatif s.d. {months[month-1]} {year}</small><p><strong>{rupiah(cumulativeTarget(report.target,month))}</strong></p></div></div>:report?<p>Target tidak tersedia.</p>:<p role="status">Memuat target periode…</p>}
      <small className="muted">Periode target dipilih manual, bukan cutoff laporan realisasi.</small>
    </>}
  </section>;
}
