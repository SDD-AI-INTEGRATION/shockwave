import { useLoadingList, LoadingArea } from './loading-list';
import { SettingsSearch, matchesSettingsSearch } from './settings-search';
import { FieldLabel } from './form-controls';
import { NavIcon } from './nav-icon';
import { TabWorkspace } from './choice-bar';
import { SessionDocumentLogo, useDocumentLogo } from './document-branding';
import { NumberInput } from './number-input';
import { TextInput, Textarea, Select } from './form-controls';
import { parseRupiahInput } from '../../../packages/shared/money';
import { CurrencyInput } from './money-input';
import { FolderOpen, Plus } from 'lucide-react';
import { useRef, useState, type ReactNode } from 'react';
import type { ProjectRow } from '../../../packages/shared/domain';
import { DocumentPreview, DocumentWorkspace } from './document-workspace';
import { SearchableSelect } from './search-select';
import { DateInput } from './date-input';
import { DocumentExport } from './document-export';
import { DocumentRevisions } from './document-revisions';
import { useProjectEditGuard } from './project-edit-guard';
import { api, Button, ConfirmDialog, dateLabel, Dialog, Empty, ErrorBox, Heading, Pill } from './ui';
import {
  bastRequiredFields, bastTemplates, billingLimit, blankBastFields, blankBillingRow, currencyLabel, maxBillingAmount, newBastDraft, percentLabel,
  readPercentage, terbilang, verificationComparison, type BastDraft, type BastFields, type BastKind, type BillingRow,
} from './bast-templates';

type Field = { key:Exclude<keyof BastFields,'ppn'>; label:string; type?:'date'|'textarea'|'percentage' };
const common:Field[]=[
  {key:'work',label:'Nama pekerjaan'},{key:'date',label:'Tanggal dokumen',type:'date'},{key:'city',label:'Kota penandatanganan'},
  {key:'location',label:'Lokasi pekerjaan',type:'textarea'},
];
const customer:Field[]=[
  {key:'customer',label:'Perusahaan Pihak Pertama'},{key:'division',label:'Divisi Pihak Pertama'},
  {key:'customerSigner',label:'Penanda tangan Pihak Pertama'},{key:'customerRole',label:'Jabatan Pihak Pertama'},
];
const provider:Field[]=[
  {key:'provider',label:'Perusahaan penyedia'},{key:'providerSigner',label:'Nama penanda tangan'},
  {key:'providerRole',label:'Jabatan penanda tangan'},
];
const reference:Field[]=[
  {key:'spk',label:'Nomor SPK'},{key:'spkDate',label:'Tanggal SPK',type:'date'},
  {key:'pks',label:'Nomor PKS'},{key:'pksDate',label:'Tanggal PKS',type:'date'},
];
const monitoring:Field[]=[
  {key:'commitment',label:'PDN komitmen (%)',type:'percentage'},{key:'progress',label:'Progres pekerjaan (%)',type:'percentage'},
  {key:'interim',label:'PDN capaian sementara (%)',type:'percentage'},
];
const verification:Field[]=[
  {key:'commitment',label:'PDN komitmen (%)',type:'percentage'},{key:'final',label:'PDN hasil verifikasi (%)',type:'percentage'},
];
const examples:Record<Field['key'],string>={
  work:'Pengembangan Portal Layanan',date:'24/11/2026',city:'Jakarta',location:'Kantor pusat, Jakarta Selatan',
  attachments:'Berita acara pengujian\nLaporan penyelesaian pekerjaan',customer:'PT Nusantara Digital',division:'Divisi Teknologi Informasi',
  customerSigner:'Rani Pratama',customerRole:'Manajer Teknologi Informasi',provider:'PT Mitra Solusi Teknologi',
  providerSigner:'Dimas Saputra',providerRole:'Manajer Proyek',address:'Jl. Melati No. 12, Jakarta',
  start:'01/09/2026',end:'30/11/2026',spk:'SPK-014/2026',spkDate:'27/08/2026',pks:'PKS-008/2026',pksDate:'24/08/2026',
  commitment:'55,50',progress:'75',interim:'48,25',final:'57,80',
};
const templateKeys=Object.keys(bastTemplates) as BastKind[];
const dayName=new Intl.DateTimeFormat('id-ID',{weekday:'long',timeZone:'UTC'});
const monthName=new Intl.DateTimeFormat('id-ID',{month:'long',timeZone:'UTC'});
const valueOrDash=(value:string)=>value.trim()||'—';

function introduction(date:string){
  if(!date)return 'Pada hari dan tanggal tersebut, kami yang bertanda tangan di bawah ini';
  const day=new Date(date+'T00:00:00Z');
  const dayNumber=day.getUTCDate();
  const inWords=terbilang(dayNumber);
  return `Pada hari ini, ${dayName.format(day)} tanggal ${dayNumber} (${inWords.charAt(0).toUpperCase()+inWords.slice(1)}) bulan ${monthName.format(day)} tahun ${day.getUTCFullYear()}, kami yang bertanda tangan di bawah ini`;
}

type BastRecord={id:string;version:number;updated:string;data:BastDraft&{kind:BastKind;published?:boolean;logo?:string}};
const endpoint='/documents/bast';
const recordDraft=({data:{projectId,fields,billing}}:BastRecord):BastDraft=>({projectId,fields,billing});
function hasInput(draft:BastDraft){
  return Boolean(draft.projectId)||Object.keys(blankBastFields).some(key=>draft.fields[key as keyof BastFields]!==blankBastFields[key as keyof BastFields])||
    draft.billing.some(row=>row.description||row.amount||row.document!=='Berita Acara Serah Terima Pekerjaan');
}

export function Bast({projects,allProjects=projects,userId,allowLogoChange,canCreate,canUpdate,canDelete,notify}:{
  projects:ProjectRow[];allProjects?:ProjectRow[];userId:string;allowLogoChange:boolean;canCreate:boolean;canUpdate:boolean;canDelete:boolean;notify:(message:string)=>void;
}){
  const [kind,setKind]=useState<BastKind>('pekerjaan');
  const [drafts,setDrafts]=useState(()=>({
    pekerjaan:newBastDraft('pekerjaan'),monitoring:newBastDraft('monitoring'),verifikasi:newBastDraft('verifikasi'),
  }));
  const [error,setError]=useState('');
  const [opened,setOpened]=useState<Partial<Record<BastKind,BastRecord>>>({});
  const [archive,setArchive]=useState(false);
  const [query,setQuery]=useState('');
  const [busy,setBusy]=useState(false);
  const [publish,setPublish]=useState(false);
  const [remove,setRemove]=useState<BastRecord>();
  const [replace,setReplace]=useState<{record?:BastRecord}>();
  const [invalidDates,setInvalidDates]=useState<Partial<Record<BastKind,Partial<Record<keyof BastFields,boolean>>>>>({});
  const [editorEpoch,setEditorEpoch]=useState(0);
  const writing=useRef(false);
  const {items:records,setItems:setRecords,loading,error:loadError,retry}=useLoadingList<BastRecord>(archive?endpoint:undefined);
  const record=opened[kind];
  const allowDraft=!record?.data.published&&(record?canUpdate:canCreate);
  const savedRows=records.filter(({data,updated})=>{
    const project=allProjects.find(item=>item.id===data.projectId);
    return matchesSettingsSearch(query,project?.code,project?.detail.name,project?.detail.customer,
      data.fields.work,data.fields.customer,data.fields.provider,bastTemplates[data.kind].label,data.published?'Terbit':'Draf',
      data.fields.date,dateLabel(data.fields.date,'short'),dateLabel(updated,'short'));
  });

  const paper=useRef<HTMLElement>(null);
  const draft=drafts[kind];
  const fields=draft.fields;
  const isWork=kind==='pekerjaan';
  const invalidPeriod=isWork&&Boolean(fields.start&&fields.end&&fields.end<fields.start);
  const billingAmount=(raw:string)=>{
    const parsed=parseRupiahInput(raw);
    return parsed!==null&&Number.isInteger(parsed)&&parsed<=maxBillingAmount?parsed:null;
  };
  const invalidPercent=(kind==='monitoring'?monitoring:kind==='verifikasi'?verification:[]).some(({key})=>Boolean(fields[key])&&readPercentage(fields[key])===null);
  const invalidBilling=draft.billing.some(row=>Boolean(row.amount)&&billingAmount(row.amount)===null);
  const invalidDate=Object.values(invalidDates[kind]??{}).some(Boolean);
  const total=draft.billing.reduce((sum,row)=>sum+(billingAmount(row.amount)??0),0);
  function hasChanges(target:BastKind){
    const old=opened[target];
    return Object.values(invalidDates[target]??{}).some(Boolean)||
      (old?JSON.stringify(recordDraft(old))!==JSON.stringify(drafts[target]):hasInput(drafts[target]));
  }
  const guard=useProjectEditGuard(templateKeys.some(hasChanges)||busy,()=>writing.current,()=>{});
  const patch=(update:Partial<BastDraft>)=>{if(allowDraft&&!writing.current)setDrafts(previous=>({...previous,[kind]:{...previous[kind],...update}}))};
  const changeField=(key:keyof BastFields,value:string)=>patch({fields:{...fields,[key]:value}});
  function chooseProject(id:string){
    const project=projects.find(row=>row.id===id);
    patch({projectId:id,fields:project?{
      ...fields,work:project.detail.name,providerSigner:project.detail.pm,...(isWork?{customer:project.detail.customer}:{}),
    }:fields});
  }
  function install(next?:BastRecord){
    const nextKind=next?.data.kind??kind;
    setKind(nextKind);
    setDrafts(previous=>({...previous,[nextKind]:next?recordDraft(next):newBastDraft(nextKind)}));
    setInvalidDates(previous=>({...previous,[nextKind]:undefined}));
    setEditorEpoch(value=>value+1);
    setOpened(previous=>({...previous,[nextKind]:next}));
    setArchive(false);setReplace(undefined);setError('');
  }
  function open(next?:BastRecord){
    if(writing.current)return;
    const nextKind=next?.data.kind??kind;
    if(hasChanges(nextKind))setReplace({record:next});else install(next);
  }
  async function save(issued=false){
    if(writing.current||!allowDraft||invalidDate||invalidPeriod||invalidBilling||invalidPercent||issued&&blocked)return;
    writing.current=true;setBusy(true);setError('');
    try{
      const saved=await api<BastRecord>(endpoint+'/'+(record?.id??crypto.randomUUID()),'PUT',{version:record?.version??0,data:{...draft,kind},publish:issued});
      setOpened(previous=>({...previous,[kind]:saved}));
      setDrafts(previous=>({...previous,[kind]:recordDraft(saved)}));
      setRecords(list=>[saved,...list.filter(item=>item.id!==saved.id)]);
      setPublish(false);notify(issued?'BAST diterbitkan.':'Draf BAST disimpan.');
    }catch(error){setError((error as Error).message)}
    finally{writing.current=false;setBusy(false)}
  }
  async function deleteRecord(){
    if(!remove||writing.current)return;
    writing.current=true;setBusy(true);setError('');
    try{
      await api(endpoint+'/'+remove.id,'DELETE',{version:remove.version});
      setRecords(rows=>rows.filter(item=>item.id!==remove.id));
      const target=remove.data.kind;
      if(opened[target]?.id===remove.id){
        setOpened(previous=>({...previous,[target]:undefined}));
        setDrafts(previous=>({...previous,[target]:newBastDraft(target)}));
        setInvalidDates(previous=>({...previous,[target]:undefined}));setEditorEpoch(value=>value+1);
      }
      setRemove(undefined);notify('Dokumen BAST dihapus.');
    }catch(error){setError((error as Error).message)}
    finally{writing.current=false;setBusy(false)}
  }
  function changeBilling(id:string, update:Partial<BillingRow>){
    patch({billing:draft.billing.map(row=>row.id===id?{...row,...update}:row)});
  }
  const requiredFields=new Set(bastRequiredFields(kind));
  const invalid=invalidDate||invalidPeriod||invalidBilling||invalidPercent;
  const blocked=invalid||[...requiredFields].some(key=>!fields[key].trim());
  const inputs=(items:Field[])=>items.map(({key,label,type})=>{
    const placeholder=examples[key];
    const required=requiredFields.has(key);
    const invalid=type==='percentage'&&!!fields[key]&&readPercentage(fields[key])===null;
    return <label key={key} className={type==='textarea'||key==='work'?'span-full':undefined}>
      <FieldLabel label={label} required={required}/>
      {type==='textarea'?<Textarea aria-required={required||undefined} placeholder={placeholder} grow="note" value={fields[key]} onChange={e=>changeField(key,e.target.value)}/>
        :type==='date'?<DateInput aria-required={required||undefined} label={label} placeholder={placeholder} aria-invalid={key==='end'&&invalidPeriod||undefined}
          aria-describedby={key==='end'&&invalidPeriod?'bast-period':undefined} value={fields[key]} onValue={value=>changeField(key,value)}
          onInvalidDraft={invalid=>setInvalidDates(previous=>({...previous,[kind]:{...previous[kind],[key]:invalid}}))}/>
        :type==='percentage'?<NumberInput aria-required={required||undefined} placeholder={placeholder} max={100}
          aria-invalid={invalid||undefined} aria-describedby={invalid?key+'-range':undefined}
          value={fields[key]} onValue={value=>changeField(key,value)}/>
        :<TextInput aria-required={required||undefined} type="text" placeholder={placeholder}
          value={fields[key]} onChange={e=>changeField(key,e.target.value)}/>}
      {invalid&&<small className="bast-invalid" id={key+'-range'}>Masukkan angka 0–100 hingga dua desimal.</small>}
      {key==='end'&&invalidPeriod&&<small className="bast-invalid" id="bast-period">Akhir periode tidak boleh mendahului awal periode.</small>}
    </label>;
  });

  return <div className="print-scope bast-page">
    <div className="no-print">
      <Heading title="BAST" description="Susun berita acara pekerjaan dan dokumen capaian Produk Dalam Negeri (PDN)." actions={<>
        <Button className="button" disabled={busy} onClick={()=>{setError('');setArchive(true);retry()}}><FolderOpen size={16}/> Arsip dokumen</Button>
        {canCreate&&<Button className="button primary" disabled={busy} onClick={()=>open()}><Plus size={16}/> Dokumen baru</Button>}
        {record&&<DocumentRevisions key={record.id} path={endpoint+'/'+record.id} version={record.version}/>}
      </>}/>
    </div>
    <TabWorkspace label="Jenis dokumen" tabs={templateKeys.map(id=>({id,label:bastTemplates[id].label}))} value={kind}
      onChange={id=>{if(!busy){setKind(id);setError('')}}}>
    {error&&<ErrorBox message={error}/>}
    <DocumentWorkspace userId={userId} preview={<DocumentPreview key={kind} paper={paper}
      toolbar={<Pill tone={record?.data.published?'green':'neutral'}>{record?.data.published?'Terbit':invalid?'Periksa isian':'Draf'}</Pill>}
      actions={<>{<DocumentExport disabled={blocked} paper={paper} name={bastTemplates[kind].label.replaceAll(' ','-')+(fields.date?'-'+fields.date:'')} formats={['Word','PDF']} onError={setError}/>}</>}>
      <article ref={paper} className="paper bast-paper"><BastDocument kind={kind} draft={draft} total={total} savedLogo={record?.data.logo}/></article>
    </DocumentPreview>}>
      {allowDraft&&<section className="panel padded no-print bast-editor" aria-label="Isi dokumen"><fieldset key={kind+':'+editorEpoch} disabled={busy} className="clean-fieldset">
        <h2>Isi dokumen</h2>
        <EditGroup title="Identitas dokumen">
          {(projects.length>0||Boolean(draft.projectId))&&<div className="span-full field"><label htmlFor="bast-project">Proyek</label>
            <SearchableSelect id="bast-project" label="Proyek" value={draft.projectId} emptyLabel="Pilih proyek atau isi pekerjaan manual" example="Pengembangan Portal Layanan"
              legacyLabel={allProjects.find(project=>project.id===draft.projectId)?.detail.name||fields.work}
              options={projects.map(project=>({id:project.id,label:[project.code,project.detail.name].filter(Boolean).join(' · ')}))} disabled={Boolean(record)||busy} onChange={chooseProject}/>
          </div>}
          {inputs(common.slice(0,3))}
          {isWork&&inputs([{key:'start',label:'Awal periode pekerjaan',type:'date'},{key:'end',label:'Akhir periode pekerjaan',type:'date'}])}
          {inputs(common.slice(3))}
        </EditGroup>
        {isWork&&<EditGroup title="Pihak Pertama">{inputs(customer)}</EditGroup>}
        <EditGroup title={isWork?'Pihak Kedua':'Penyedia barang dan/atau jasa'}>
          {inputs(isWork?provider:[...provider,{key:'address',label:'Alamat penyedia',type:'textarea'}])}
        </EditGroup>
        {isWork?<><EditGroup title="Dasar serah terima">{inputs(reference)}</EditGroup>
          <EditGroup title="Rincian tagihan">
            <label>Perlakuan PPN<Select value={fields.ppn} onChange={e=>changeField('ppn',e.target.value)}>
              <option>Termasuk PPN</option><option>Belum termasuk PPN</option><option>Tanpa keterangan</option>
            </Select></label>
            {draft.billing.map((row,index)=><fieldset key={row.id} className="clean-fieldset bast-billing-row span-full">
              <legend>Tagihan {index+1}</legend>
              <div className="field-grid">
                <label className="span-full">Nama dokumen<TextInput placeholder="BAST Tahap 1" value={row.document} onChange={e=>changeBilling(row.id,{document:e.target.value})}/></label>
                <label className="span-full">Deskripsi pekerjaan<Textarea grow="paragraph" placeholder="Implementasi dan pengujian portal" value={row.description} onChange={e=>changeBilling(row.id,{description:e.target.value})}/></label>
                <label>Total tagihan (Rp)<CurrencyInput whole maxAmount={maxBillingAmount} placeholder="25.000.000" value={row.amount}
                  onValue={value=>changeBilling(row.id,{amount:value})}/></label>
                <div className="bast-remove-line">
                  <button className="icon-button danger-text" type="button" aria-label={'Hapus tagihan '+(index+1)} title="Hapus tagihan" onClick={()=>patch({billing:draft.billing.filter(item=>item.id!==row.id)})}><NavIcon name="trash"/></button>
                </div>
              </div>
            </fieldset>)}
            <div className="split span-full bast-billing-total">
              <Button className="button compact" disabled={draft.billing.length>=billingLimit} onClick={()=>patch({billing:[...draft.billing,blankBillingRow()]})}><Plus size={15}/> Tambah tagihan</Button>
              <strong>{invalidBilling?'Periksa nilai tagihan':currencyLabel(total)}</strong>
            </div>
          </EditGroup></>:<EditGroup title="Capaian PDN">
          {inputs(kind==='monitoring'?monitoring:verification)}
          {kind==='verifikasi'&&readPercentage(fields.final)!==null&&readPercentage(fields.commitment)!==null&&<p className="span-full muted" aria-live="polite">{verificationComparison(fields)}</p>}
        </EditGroup>}
        {allowLogoChange&&<SessionDocumentLogo scope="bast"/>}
        <div className="heading-actions">
          <Button className="button" disabled={busy||invalid||Boolean(record&&!hasChanges(kind))} onClick={()=>void save()}>Simpan draf</Button>
          <Button className="button primary" disabled={busy||blocked} onClick={()=>setPublish(true)}>Terbitkan BAST</Button>
        </div>
      </fieldset></section>}
    </DocumentWorkspace>
    </TabWorkspace>
    {archive&&<Dialog title="Arsip dokumen BAST" restoreFocus close={()=>{if(!busy)setArchive(false)}}>
      <div className="dialog-content fields">
        <SettingsSearch label="Cari arsip BAST" placeholder="Cari proyek, pelanggan, jenis, atau status…" value={query} change={setQuery} count={savedRows.length} total={records.length}/>
        {loading||loadError?<LoadingArea message="Memuat arsip BAST…" error={loadError} retry={retry}/>:
          !savedRows.length?<Empty>{query.trim()?'Tidak ada dokumen yang cocok.':'Belum ada dokumen BAST tersimpan.'}</Empty>:
          savedRows.map(item=><div className="history-row" key={item.id}>
            <Button className="table-link" disabled={busy} onClick={()=>open(item)}>{item.data.fields.work||bastTemplates[item.data.kind].label}
              <small className="block muted">{bastTemplates[item.data.kind].label} · {item.data.published?'Terbit':'Draf'} · {dateLabel(item.updated,'short')}</small>
            </Button>
            {canDelete&&<Button className="icon-button danger-text" disabled={busy} aria-label={'Hapus '+(item.data.fields.work||bastTemplates[item.data.kind].label)} onClick={()=>{setError('');setRemove(item)}}><NavIcon name="trash"/></Button>}
          </div>)}
      </div>
    </Dialog>}
    {publish&&<ConfirmDialog title="Terbitkan BAST" object={fields.work} consequence="Dokumen diterbitkan dan dikunci dari perubahan." confirmLabel="Terbitkan BAST"
      error={error} pending={busy?'Menerbitkan…':undefined} onCancel={()=>{if(!busy)setPublish(false)}} onConfirm={()=>save(true)}/>}
    {remove&&<ConfirmDialog title="Hapus BAST" object={remove.data.fields.work||bastTemplates[remove.data.kind].label}
      consequence="Dokumen akan dihapus permanen dari arsip." confirmLabel="Hapus dokumen" deleteAction error={error}
      pending={busy?'Menghapus…':undefined} onCancel={()=>{if(!busy)setRemove(undefined)}} onConfirm={deleteRecord}/>}
    {replace&&<ConfirmDialog title="Ganti draf aktif" object={bastTemplates[replace.record?.data.kind??kind].label}
      consequence="Perubahan yang belum disimpan pada draf aktif akan dibuang." confirmLabel="Lanjutkan"
      onCancel={()=>setReplace(undefined)} onConfirm={()=>install(replace.record)}/>}
    {guard.confirming&&<ConfirmDialog title="Buang perubahan BAST" object={bastTemplates[kind].label}
      consequence="Perubahan draf yang belum disimpan akan dibuang." confirmLabel="Buang perubahan"
      onCancel={guard.cancel} onConfirm={guard.discard}/>}

  </div>;
}

function EditGroup({title,children}:{title:string;children:ReactNode}){
  return <section className="bast-edit-group">
    <h3>{title}</h3><div className="field-grid">{children}</div>
  </section>;
}

function BastDocument({kind,draft,total,savedLogo}:{kind:BastKind;draft:BastDraft;total:number;savedLogo?:string}){
  const logo=useDocumentLogo('bast');
  const f=draft.fields;
  const isWork=kind==='pekerjaan';
  const refs=[
    {label:'SPK',number:f.spk,date:f.spkDate},{label:'PKS',number:f.pks,date:f.pksDate},
  ].filter(item=>item.number||item.date);
  const period=[f.start,f.end].filter(Boolean).map(value=>dateLabel(value)).join(' – ');
  const ppn=f.ppn==='Tanpa keterangan'?'':' ('+f.ppn+')';
  return <>
    <header className="document-letterhead">
      <img className="paper-logo" src={savedLogo??logo} alt="Logo dokumen"/>
      <h2>{bastTemplates[kind].title}</h2>
      <p className="bast-work-title"><strong>{valueOrDash(f.work)}</strong></p>
      {isWork&&period&&<p>Periode pekerjaan {period}</p>}
    </header>
    <dl className="paper-fields bast-fields">
      <div><dt>Lokasi</dt><dd className="pre-wrap">{valueOrDash(f.location)}</dd></div>
      <div><dt>Tanggal</dt><dd>{dateLabel(f.date)}</dd></div>
      {f.attachments.trim()&&<div><dt>Lampiran</dt><dd className="pre-wrap">{f.attachments}</dd></div>}
    </dl>
    <div className="bast-body">
      <p>{introduction(f.date)}.</p>
      {isWork?<><ol>
        <li><strong>{valueOrDash(f.customer)}</strong>, selanjutnya disebut Pihak Pertama.</li>
        <li><strong>{valueOrDash(f.provider)}</strong>, selanjutnya disebut Pihak Kedua.</li>
      </ol>
      {refs.length>0&&<section className="paper-section">
        <h3>Dasar serah terima</h3><dl className="paper-fields bast-fields">
          {refs.map(({label,number,date})=><div key={label}><dt>{label}</dt><dd>{[number,date&&'tanggal '+dateLabel(date)].filter(Boolean).join(' · ')}</dd></div>)}
        </dl>
      </section>}
      <p>Pihak Pertama telah menerima hasil pekerjaan <strong>{valueOrDash(f.work)}</strong> yang diserahkan oleh Pihak Kedua{f.spk?' sesuai dengan Surat Perintah Kerja '+f.spk:''}{f.spk&&f.spkDate?' tanggal '+dateLabel(f.spkDate):''}.</p>
      <section className="paper-section">
        <h3>Rincian tagihan</h3>
        <p>Atas pekerjaan yang telah dilaksanakan, Pihak Kedua berhak menagihkan pembayaran kepada Pihak Pertama sebesar <strong>{draft.billing.some(row=>row.amount)?currencyLabel(total)+ppn:'—'}</strong>.</p>
        <table className="bast-invoice-table">
          <thead><tr><th>No</th><th>Nama dokumen</th><th>Deskripsi pekerjaan</th><th>Total tagihan</th></tr></thead>
          <tbody>{draft.billing.map((row,index)=><tr key={row.id}><td>{index+1}</td><td>{valueOrDash(row.document)}</td><td>{valueOrDash(row.description)}</td><td>{row.amount?currencyLabel(parseRupiahInput(row.amount)??0):'—'}</td></tr>)}</tbody>
        </table>
        {draft.billing.some(row=>row.amount)&&<p className="bast-terbilang"><strong>Terbilang</strong> · {terbilang(total)} rupiah.</p>}
      </section></>:<>
        <dl className="paper-fields bast-fields">
          <div><dt>Nama</dt><dd>{valueOrDash(f.providerSigner)}</dd></div><div><dt>Jabatan</dt><dd>{valueOrDash(f.providerRole)}</dd></div>
          <div><dt>Perusahaan</dt><dd>{valueOrDash(f.provider)}</dd></div><div><dt>Alamat</dt><dd className="pre-wrap">{valueOrDash(f.address)}</dd></div>
        </dl>
        <section className="paper-section">
          <h3>{kind==='monitoring'?'Hasil monitoring':'Hasil verifikasi akhir'}</h3>
          <p>{kind==='monitoring'?'Monitoring Capaian PDN':'Verifikasi Akhir Capaian PDN'} untuk pekerjaan <strong>{valueOrDash(f.work)}</strong> oleh <strong>{valueOrDash(f.provider)}</strong> memperoleh hasil berikut.</p>
          <ol>
            <li>Nilai PDN komitmen sebesar <strong>{percentLabel(f.commitment)}</strong>.</li>
            {kind==='monitoring'?<li>Pada progres pekerjaan <strong>{percentLabel(f.progress)}</strong>, nilai PDN capaian sementara sebesar <strong>{percentLabel(f.interim)}</strong>.</li>:<>
              <li>Nilai PDN hasil verifikasi sebesar <strong>{percentLabel(f.final)}</strong>.</li>
              <li>{verificationComparison(f)}</li>
            </>}
          </ol>
          {kind==='verifikasi'&&<p>{valueOrDash(f.provider)} menyatakan bahwa Verifikasi Akhir Capaian PDN telah dilaksanakan sesuai dengan prosedur dan ketentuan yang berlaku.</p>}
        </section>
      </>}
      <p>Demikian {isWork?'Berita Acara ini':kind==='monitoring'?'laporan ini':'pernyataan ini'} dibuat dan ditandatangani di {valueOrDash(f.city)} pada tanggal tersebut di atas dalam rangkap secukupnya untuk dipergunakan sebagaimana mestinya.</p>
    </div>
    <div className="bast-signatures">
      <table aria-label="Penanda tangan">
        <thead><tr>{isWork&&<th scope="col">Pihak Pertama</th>}<th scope="col">{isWork?'Pihak Kedua':'Penyedia Barang dan/atau Jasa'}</th></tr></thead>
        <tbody>
          <tr>{isWork&&<td>{valueOrDash(f.customer)}{f.division&&<><br/>{f.division}</>}</td>}<td>{valueOrDash(f.provider)}</td></tr>
          <tr data-export-row-height="44">{isWork&&<td/>}<td/></tr>
          <tr>{isWork&&<td><strong>{valueOrDash(f.customerSigner)}</strong><br/>{valueOrDash(f.customerRole)}</td>}<td><strong>{valueOrDash(f.providerSigner)}</strong><br/>{valueOrDash(f.providerRole)}</td></tr>
        </tbody>
      </table>
    </div>
  </>;
}
