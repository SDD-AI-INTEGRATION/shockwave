import { Pencil, Plus, Search } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { corporateTargetSchema, type CorporateTarget } from '../../../packages/shared/corporate-target';
import { formatRupiahMillionsCompact, formatMoneyNumber, parseRupiahInput } from '../../../packages/shared/money';
import { FormField, TextInput } from './form-controls';
import { api, Button, DataTable, Dialog, ErrorBox, PendingButton } from './ui';

export function CorporateTargetSettings({notify}:{notify:(message:string)=>void}){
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
      <Button type="button" className="button primary" disabled={!targets} onClick={()=>setEditing(null)}>
        <Plus size={16} aria-hidden="true"/> Tambah tahun
      </Button>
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
    {rows&&<DataTable rows={rows} rowKey={target=>String(target.year)} paginate={false}
      empty={yearQuery?'Tidak ada tahun yang cocok.':'Belum ada target korporat.'} columns={[
        {id:'year',label:'Tahun',sort:target=>target.year,render:target=><strong>{target.year}</strong>},
        {id:'amount',label:'Target tahunan (Rp juta)',render:target=>formatRupiahMillionsCompact(target.amount)},
        ...[0,1,2,3].map(i=>({id:'quarter-'+i,label:'Q'+(i+1)+' (Rp juta)',render:(target:CorporateTarget)=><>
          {formatRupiahMillionsCompact(target.amount*target.weights[i]/100)}
          <small className="block muted">{target.weights[i].toLocaleString('id-ID')}%</small>
        </>})),
        {id:'actions',label:'Tindakan',render:target=><div className="row-actions">
          <Button type="button" className="icon-button" aria-label={'Ubah target '+target.year} title="Ubah target" onClick={()=>setEditing(target)}>
            <Pencil size={16} aria-hidden="true"/>
          </Button>
        </div>},
      ]}/>}
    {editing!==undefined&&<TargetForm entry={editing} close={()=>setEditing(undefined)} saved={entries=>{
      setTargets(entries);setEditing(undefined);notify('Target korporat disimpan.');
    }}/>}
  </section>;
}

function TargetForm({entry,close,saved}:{entry:CorporateTarget|null;close:()=>void;saved:(entries:CorporateTarget[])=>void}){
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  async function submit(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    if(busy)return;
    const fields=new FormData(event.currentTarget);
    const weight=(name:string)=>Number(String(fields.get(name)??'').trim().replace(',','.'));
    const target=corporateTargetSchema.safeParse({
      year:entry?.year??Number(fields.get('year')),amount:parseRupiahInput(String(fields.get('amount')??'')),
      weights:[0,1,2,3].map(i=>weight('quarter-'+i)),
      monthly:entry?.monthly,
    });
    if(!target.success){
      setError('Isi target tahunan dalam rupiah. Total bobot Q1–Q4 harus 100%.');
      return;
    }
    setBusy(true);setError('');
    try{saved(await api<CorporateTarget[]>('/workspace/corporate-targets','PUT',{target:target.data,editing:Boolean(entry)}))}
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
        {error&&<ErrorBox message={error}/>}
      </div>
      <div className="dialog-actions">
        <Button type="button" className="button" disabled={busy} onClick={close}>Batal</Button>
        <PendingButton type="submit" className="button primary" pending={busy?'Menyimpan…':undefined}>Simpan</PendingButton>
      </div>
    </form>
  </Dialog>;
}
