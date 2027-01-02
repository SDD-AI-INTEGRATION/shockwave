import {TextInput,Textarea} from './form-controls';
import {SafeDocumentLogo} from './safe-document-logo';
import {useDocumentLogo} from './document-branding';
import {Button} from './ui';
import {terbilang,type BastDraft,type BastKind,type BastFields} from './bast-templates';
import {emptyBastHtmlData} from './bast-html-source';
import './bast-software-approved.css';

export const softwareLayoutVersion='reviewed-v1';
export const softwareTitles={fsdtsd:'FUNCTIONAL SPECIFICATION DOCUMENT / FSD',sit:'SYSTEM INTEGRATION TEST / SIT',uat:'USER ACCEPTANCE TEST / UAT',golive:'GO LIVE',pir:'POST IMPLEMENTATION REVIEW (PIR)',trainingSoftware:'TRAINING'} as const;
export type SoftwareKind=keyof typeof softwareTitles;
export const isReviewedSoftwareKind=(kind:BastKind):kind is SoftwareKind=>Object.hasOwn(softwareTitles,kind);
export const softwareLabels:Record<SoftwareKind,string>={fsdtsd:'BA FSD',sit:'BA SIT',uat:'BA UAT',golive:'BA GO LIVE',pir:'BA PIR',trainingSoftware:'BA TRAINING'};
export const softwareMarker=(draft:BastDraft)=>draft.htmlData?.fields.softwareLayout===softwareLayoutVersion;
export const withSoftwareMarker=(draft:BastDraft):BastDraft=>{
 const html=draft.htmlData??emptyBastHtmlData();
 return {...draft,htmlData:{...html,fields:{...html.fields,softwareLayout:softwareLayoutVersion}}};
};
export function softwareRequired(kind:SoftwareKind):Array<keyof BastFields>{
 return ['work','date','customer','customerSigner','customerRole','provider','providerSigner','providerRole',...(kind==='fsdtsd'?['city' as const]:[])];
}
const definitions={
 fsdtsd:[['softwareFsdDocument','Nama dokumen FSD','text',true,'FSD'],['softwareFsdReview','Catatan penerimaan atau pemeriksaan','textarea',false,'']],
 sit:[['softwareParticipants','Divisi/tim dan peserta SIT','textarea',true,''],['softwareSupportTeam','Tim pendamping','text',true,'']],
 uat:[['softwareParticipants','Divisi/user yang terlibat dalam UAT','textarea',true,'']],
 golive:[['softwareSystem','Nama aplikasi/sistem','text',false,''],['softwareEnvironment','Lingkungan tujuan','text',true,'production']],
 pir:[['softwareSystem','Nama aplikasi/sistem','text',false,''],['softwareReport','Judul/referensi laporan PIR','text',true,''],['softwareReportNumber','Nomor laporan PIR','text',false,''],['softwareReportDate','Tanggal laporan PIR','date',false,''],['softwareReportIssuer','Penerbit laporan PIR','text',true,'']],
 trainingSoftware:[['softwareTrainingStart','Tanggal mulai training','date',true,''],['softwareTrainingEnd','Tanggal selesai training','date',false,''],['softwareTrainingLocation','Lokasi atau metode training','text',true,''],['softwareParticipants','Peserta/divisi training','textarea',true,''],['softwareTrainer','Nama trainer atau tim pelaksana','text',true,''],['softwareTrainingNotes','Catatan hasil training','textarea',false,'']],
} as const;
const shown=(v?:string)=>v?.trim()||'-';
const value=(draft:BastDraft,key:string,defaultValue='')=>draft.htmlData?.fields[key]??defaultValue;
const activities=(draft:BastDraft)=>draft.htmlData?.rows.softwareActivities??[{activity:''}];
const formatDate=(raw?:string)=>raw?new Intl.DateTimeFormat('id-ID',{day:'numeric',month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(raw+'T00:00:00Z')):'-';
const dayName=(raw:string)=>raw?new Intl.DateTimeFormat('id-ID',{weekday:'long',timeZone:'UTC'}).format(new Date(raw+'T00:00:00Z')):'-';
const dateValid=(raw?:string)=>!raw||/^\d{4}-\d{2}-\d{2}$/.test(raw)&&!Number.isNaN(Date.parse(raw+'T00:00:00Z'))&&new Date(raw+'T00:00:00Z').toISOString().slice(0,10)===raw;
const defaultField=(draft:BastDraft,key:string,fallback:string)=>value(draft,key,fallback);
export function softwareIssues(kind:SoftwareKind,draft:BastDraft,requireConfirmation=true){
 const f=draft.fields,issues:string[]=[];
 for(const [key,label,control,required,fallback] of definitions[kind]){
   const v=defaultField(draft,key,fallback);
   if(required&&!v.trim())issues.push('Lengkapi '+label);
   if(control==='date'&&!dateValid(v))issues.push('Periksa '+label);
 }
 for(const [label,num,dt] of [['SPK',f.spk,f.spkDate],['PKS',f.pks,f.pksDate],['ST',value(draft,'softwareSt'),value(draft,'softwareStDate')]]){
   if(Boolean(num.trim())!==Boolean(dt.trim()))issues.push('Lengkapi pasangan nomor dan tanggal '+label);
   if(!dateValid(dt))issues.push('Periksa tanggal '+label);
 }
 if(kind==='sit'||kind==='trainingSoftware'){
   if(!activities(draft).some(row=>row.activity?.trim())||activities(draft).some(row=>!row.activity?.trim()))
     issues.push(kind==='sit'?'Lengkapi daftar kegiatan SIT':'Lengkapi daftar materi training');
 }
 const start=value(draft,'softwareTrainingStart'),end=value(draft,'softwareTrainingEnd');
 if(kind==='trainingSoftware'&&start&&end&&end<start)issues.push('Tanggal akhir training mendahului awal');
 if(kind!=='fsdtsd'&&!/^(?:[1-9]|[1-9][0-9]|100)$/.test(value(draft,'softwareCopies','3')))issues.push('Jumlah rangkap harus 1–100');
 if(requireConfirmation&&value(draft,'softwareConfirmed')!=='yes')issues.push('Konfirmasi pelaksanaan dan isi berita acara');
 return issues;
}
export function BastSoftwareFields({kind,draft,disabled,onChange}:{kind:SoftwareKind;draft:BastDraft;disabled:boolean;onChange:(draft:BastDraft)=>void}){
 const html=draft.htmlData??emptyBastHtmlData();
 const set=(key:string,v:string)=>onChange({...draft,htmlData:{...html,fields:{...html.fields,softwareLayout:softwareLayoutVersion,...(key==='softwareConfirmed'?{}:{softwareConfirmed:''}),[key]:v}}});
 const setRows=(rows:Record<string,string>[])=>onChange({...draft,htmlData:{...html,fields:{...html.fields,softwareLayout:softwareLayoutVersion,softwareConfirmed:''},rows:{...html.rows,softwareActivities:rows}}});
 const input=(key:string,label:string,control:string,required:boolean,fallback:string='')=><label key={key} className={control==='textarea'?'span-full':undefined}>{label}{required?' *':''}
   {control==='textarea'?<Textarea value={value(draft,key,fallback)} disabled={disabled} maxLength={3000} onChange={e=>set(key,e.target.value)}/>:
    control==='date'?<input type="date" aria-label={label} required={required} disabled={disabled} value={value(draft,key,fallback)} onChange={e=>set(key,e.target.value)}/>:
    <TextInput value={value(draft,key,fallback)} disabled={disabled} maxLength={250} aria-required={required||undefined} onChange={e=>set(key,e.target.value)}/>}
 </label>;
 return <>
 <section className="panel padded document-field-card"><h3>Surat tugas (opsional)</h3><div className="field-grid">{input('softwareSt','Nomor ST','text',false)}{input('softwareStDate','Tanggal ST','date',false)}</div></section>
 <section className="panel padded document-field-card"><h3>Pelaksanaan dan hasil</h3><div className="field-grid">
 {definitions[kind].map(([key,label,control,required,fallback])=>input(key,label,control,required,fallback))}
 {(kind==='sit'||kind==='trainingSoftware')&&<div className="span-full fields"><strong>{kind==='sit'?'Daftar kegiatan SIT':'Materi atau agenda training'}</strong>
 {activities(draft).map((row,index)=><div key={index} className="split"><Textarea aria-label={(kind==='sit'?'Kegiatan SIT ':'Materi training ')+(index+1)} value={row.activity??''} disabled={disabled} maxLength={3000} onChange={e=>setRows(activities(draft).map((item,i)=>i===index?{activity:e.target.value}:item))}/><Button type="button" className="button compact" disabled={disabled||activities(draft).length===1} onClick={()=>setRows(activities(draft).filter((_,i)=>i!==index))}>Hapus</Button></div>)}
 <Button type="button" className="button compact" disabled={disabled||activities(draft).length>=100} onClick={()=>setRows([...activities(draft),{activity:''}])}>Tambah {kind==='sit'?'kegiatan':'materi'}</Button></div>}
 {kind!=='fsdtsd'&&input('softwareCopies','Jumlah rangkap asli','text',true,'3')}
 </div></section>
 <section className="panel padded document-field-card"><h3>Konfirmasi isi</h3><label className="check"><input type="checkbox" disabled={disabled} checked={value(draft,'softwareConfirmed')==='yes'} onChange={e=>set('softwareConfirmed',e.target.checked?'yes':'')}/> Saya mengonfirmasi isi, pelaksanaan dan persetujuan sesuai fakta aktual.</label></section>
 </>;
}
export function BastSoftwarePaper({kind,draft,showLogo,savedLogo}:{kind:SoftwareKind;draft:BastDraft;showLogo:boolean;savedLogo?:string}){
 const f=draft.fields,logo=useDocumentLogo('bast');
 const v=(key:string,fallback='')=>shown(value(draft,key,fallback));
 const strong=(text:string)=> <strong>{shown(text)}</strong>;
 const dynamic=(key:string,fallback='')=>strong(v(key,fallback));
 const system=shown(value(draft,'softwareSystem')||f.work);
 const date=(raw?:string)=>dateValid(raw)?formatDate(raw):'-';
 const party=(side:'Pertama'|'Kedua',org:string,name:string,role:string)=><div className="ba-reviewed-party"><p>Nama <span className="ba-reviewed-colon">:</span> {strong(name)}</p><p>Jabatan <span className="ba-reviewed-colon">:</span> {strong(role)}</p><p>Dalam hal ini bertindak untuk dan atas nama {shown(org)}, yang selanjutnya disebut PIHAK {side.toUpperCase()}{side==='Pertama'?' dan':'.'}</p></div>;
 const list=(kind:'sit'|'trainingSoftware')=><ul className="ba-reviewed-list">{activities(draft).map((row,index)=><li key={index}>{strong(row.activity??'')}</li>)}</ul>;
 const copies=Number(value(draft,'softwareCopies','3'));
 const copiesLabel=Number.isInteger(copies)&&copies>0&&copies<=100?copies+' ('+terbilang(copies)+')':'-';
 const close=kind==='fsdtsd'?<p className="ba-reviewed-close">Demikian Berita Acara ini telah dibuat dan ditandatangani di {strong(f.city)} pada tanggal tersebut di atas dalam rangkap secukupnya untuk dapat dipergunakan seperlunya.</p>:<p className="ba-reviewed-close">Berita Acara ini dibuat dalam rangkap {strong(copiesLabel)} asli dan masing-masing mempunyai kekuatan hukum yang sama setelah ditandatangani oleh wakil sah masing-masing pihak.</p>;
 const signatures=(side:'PERTAMA'|'KEDUA',org:string,name:string,role:string)=><td><p className="ba-reviewed-signer-heading">PIHAK {side}<br/>{shown(org).toUpperCase()}</p><div className="ba-reviewed-sign-space"/><p className="ba-reviewed-signer-name">{strong(name)}<br/>{strong(role)}</p></td>;
 return <div className="ba-reviewed" data-software-layout={softwareLayoutVersion}>
  {showLogo&&<SafeDocumentLogo className="paper-logo" logo={savedLogo??logo} alt="Logo dokumen"/>}
  <table className="ba-reviewed-header" aria-label="Identitas berita acara"><colgroup><col style={{width:'59%'}}/><col style={{width:'41%'}}/></colgroup><tbody>
  <tr><td className="ba-reviewed-title"><h2>BERITA ACARA<br/>{softwareTitles[kind]}</h2></td><td rowSpan={2} className="ba-reviewed-refs"><p>SPK: {strong(f.spk)}</p><p>Tanggal: {strong(date(f.spkDate))}</p><p>ST: {dynamic('softwareSt')}</p><p>Tanggal: {strong(date(value(draft,'softwareStDate')))}</p><p>PKS: {strong(f.pks)}</p><p>Tanggal: {strong(date(f.pksDate))}</p></td></tr>
  <tr><td className="ba-reviewed-project"><strong>NAMA PROYEK:<br/>{shown(f.work).toUpperCase()}</strong></td></tr></tbody></table>
  <p className="ba-reviewed-opening">Pada hari ini {dayName(f.date)}, tanggal {strong(date(f.date))}, yang bertanda tangan di bawah ini:</p>
  {kind==='fsdtsd'?<><p>I. &nbsp; {shown(f.customer)}{f.division.trim()?', '+f.division:''},<br/> &nbsp;&nbsp;&nbsp; Untuk selanjutnya disebut PIHAK PERTAMA.</p><p>II. &nbsp; {shown(f.provider)},<br/> &nbsp;&nbsp;&nbsp; Untuk selanjutnya disebut PIHAK KEDUA.</p><p>Dengan ini setuju dan sepakat untuk:</p>
   <p>1. &nbsp; PIHAK KEDUA telah menyelesaikan pembuatan dokumen {dynamic('softwareFsdDocument','FSD')} dan menyerahkan dokumen FSD (Functional Specification Document) untuk pekerjaan {shown(f.work)}.</p>
   <p>2. &nbsp; PIHAK PERTAMA telah menerima dan melakukan pemeriksaan atas dokumen FSD dengan baik dan benar sesuai requirements. {value(draft,'softwareFsdReview').trim()&&dynamic('softwareFsdReview')}</p></>:<>
    {party('Pertama',f.customer,f.customerSigner,f.customerRole)}{party('Kedua',f.provider,f.providerSigner,f.providerRole)}
    <div className="ba-reviewed-content">
    {kind==='sit'&&<><p>Pada tanggal tersebut di atas telah dilakukan System Integration Test (SIT) untuk pengembangan {shown(f.work)}. Kegiatan dilakukan sebagai berikut:</p>{list('sit')}<p>Kegiatan ini melibatkan {dynamic('softwareParticipants')}, serta didampingi oleh {dynamic('softwareSupportTeam')}.</p></>}
    {kind==='uat'&&<p>PIHAK PERTAMA dan PIHAK KEDUA menyatakan pada tanggal tersebut di atas telah dilakukan User Acceptance Test (UAT) untuk {shown(f.work)} dengan melibatkan {dynamic('softwareParticipants')}.</p>}
    {kind==='golive'&&<p>PIHAK PERTAMA dan PIHAK KEDUA menyatakan bahwa pada tanggal tersebut di atas {system} yang dibuat telah memenuhi kebutuhan dan telah dipromosikan ke environment {dynamic('softwareEnvironment','production')}.</p>}
    {kind==='pir'&&<p>PIHAK PERTAMA dan PIHAK KEDUA menyatakan bahwa pada tanggal tersebut di atas {system} telah berjalan dengan baik dibuktikan dengan {dynamic('softwareReport')}{value(draft,'softwareReportNumber').trim()&&<> nomor {dynamic('softwareReportNumber')}</>}{value(draft,'softwareReportDate')&&<> tanggal {strong(date(value(draft,'softwareReportDate')))}</>} yang telah diterbitkan oleh {dynamic('softwareReportIssuer')}.</p>}
    {kind==='trainingSoftware'&&<><p>PIHAK PERTAMA dan PIHAK KEDUA menyatakan bahwa telah dilaksanakan training untuk {shown(f.work)} pada tanggal {strong(date(value(draft,'softwareTrainingStart'))+(value(draft,'softwareTrainingEnd')?' – '+date(value(draft,'softwareTrainingEnd')):''))} di {dynamic('softwareTrainingLocation')}.</p><p>Materi:</p>{list('trainingSoftware')}<p>Peserta: {dynamic('softwareParticipants')}</p><p>Trainer: {dynamic('softwareTrainer')}</p>{value(draft,'softwareTrainingNotes').trim()&&<p>Catatan hasil pelaksanaan: {dynamic('softwareTrainingNotes')}</p>}</>}
    </div></>}
  {f.attachments.trim()&&<p>Lampiran: {strong(f.attachments)}</p>}
  {close}
  <table className="ba-reviewed-signatures assignment-signature" aria-label="Penandatanganan"><tbody><tr>{signatures('PERTAMA',f.customer,f.customerSigner,f.customerRole)}{signatures('KEDUA',f.provider,f.providerSigner,f.providerRole)}</tr></tbody></table>
 </div>;
}
