import {TextInput,Textarea} from './form-controls';
import {Button} from './ui';
import {SafeDocumentLogo} from './safe-document-logo';
import {useDocumentLogo} from './document-branding';
import {terbilang,readPercentage,type BastDraft,type BastKind,type BastFields} from './bast-templates';
import {emptyBastHtmlData} from './bast-html-source';
import './bast-software-approved.css';
import './bast-managed-approved.css';

export const managedLayoutVersion='reviewed-v1';
export const managedTitles={pekerjaan:'SERAH TERIMA PEKERJAAN',onboarding:'ONBOARDING',sla:'LAPORAN SLA'} as const;
export type ManagedKind=keyof typeof managedTitles;
export const isReviewedManagedKind=(kind:BastKind):kind is ManagedKind=>Object.hasOwn(managedTitles,kind);
export const managedMarker=(draft:BastDraft)=>draft.htmlData?.fields.managedLayout===managedLayoutVersion;
export function withManagedMarker(draft:BastDraft):BastDraft{
 const html=draft.htmlData??emptyBastHtmlData();
 return {...draft,htmlData:{...html,fields:{...html.fields,managedLayout:managedLayoutVersion}}};
}
export function managedRequired(kind:ManagedKind):Array<keyof BastFields>{
 return ['work','date','periodLabel','customer','customerSigner','customerRole','provider','providerSigner','providerRole',...(kind==='pekerjaan'?[]:['city' as const])];
}
const v=(draft:BastDraft,key:string,fallback='')=>draft.htmlData?.fields[key]??fallback;
const show=(raw?:string)=>raw?.trim()||'-';
const dateValid=(raw?:string)=>!raw||/^\d{4}-\d{2}-\d{2}$/.test(raw)&&!Number.isNaN(Date.parse(raw+'T00:00:00Z'))&&new Date(raw+'T00:00:00Z').toISOString().slice(0,10)===raw;
const dateLabel=(raw?:string)=>raw&&dateValid(raw)?new Intl.DateTimeFormat('id-ID',{day:'numeric',month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(raw+'T00:00:00Z')):'-';
const dayLabel=(raw:string)=>raw&&dateValid(raw)?new Intl.DateTimeFormat('id-ID',{weekday:'long',timeZone:'UTC'}).format(new Date(raw+'T00:00:00Z')):'-';
const specs={pekerjaan:{key:'managedWorkRows',title:'Rincian pelaksanaan pekerjaan',columns:[['description','Uraian pekerjaan'],['result','Periode/Hasil']]},onboarding:{key:'staff',title:'Rincian tenaga ahli',columns:[['criteria','Kriteria tenaga ahli'],['name','Nama tenaga ahli'],['start','Tanggal mulai']]} } as const;
const rowsFor=(kind:'pekerjaan'|'onboarding',draft:BastDraft):Record<string,string>[]=>draft.htmlData?.rows[specs[kind].key]??[{}];
export function managedIssues(kind:ManagedKind,draft:BastDraft,requireConfirmation=true){
 const f=draft.fields,issues:string[]=[];
 for(const [label,num,dt] of [['SPK',f.spk,f.spkDate],['PKS',f.pks,f.pksDate],['ST',v(draft,'managedSt'),v(draft,'managedStDate')]]){
  if(Boolean(num.trim())!==Boolean(dt.trim()))issues.push('Lengkapi pasangan nomor dan tanggal '+label);
  if(!dateValid(dt))issues.push('Periksa tanggal '+label);
 }
 if(!dateValid(f.date))issues.push('Periksa tanggal dokumen');
 if(kind==='pekerjaan'){
  if(!v(draft,'executionPeriod').trim())issues.push('Lengkapi periode pelaksanaan pekerjaan');
  if(!/^(?:[1-9]|[1-9][0-9]|100)$/.test(v(draft,'copies','3')))issues.push('Jumlah rangkap harus 1-100');
 }
 if(kind!=='sla'){
  const spec=specs[kind],rows=rowsFor(kind,draft);
  if(!rows.length||rows.length>100||rows.some(row=>spec.columns.some(([key])=>!row[key]?.trim())))issues.push('Lengkapi '+spec.title.toLowerCase());
  if(kind==='onboarding'){
   if(rows.some(row=>!dateValid(row.start)))issues.push('Periksa tanggal mulai tenaga ahli');
   const keys=rows.map(row=>(row.name??'').trim().toLowerCase()+'|'+(row.start??'').trim());
   if(new Set(keys).size!==keys.length)issues.push('Nama dan tanggal mulai tenaga ahli tidak boleh duplikat');
  }
 }else{
  for(const [key,label] of [['totalSla','Total SLA tercapai'],['finalSla','SLA Final']])if(readPercentage(v(draft,key))===null)issues.push('Periksa '+label+' (0-100)');
 }
 if(requireConfirmation&&v(draft,'managedConfirmed')!=='yes')issues.push('Konfirmasi pelaksanaan dan isi berita acara');
 return issues;
}
export function BastManagedFields({kind,draft,disabled,onChange}:{kind:ManagedKind;draft:BastDraft;disabled:boolean;onChange:(draft:BastDraft)=>void}){
 const html=draft.htmlData??emptyBastHtmlData();
 const set=(key:string,val:string)=>onChange({...draft,htmlData:{...html,fields:{...html.fields,managedLayout:managedLayoutVersion,...(key==='managedConfirmed'?{}:{managedConfirmed:''}),[key]:val}}});
 const setRows=(key:string,rows:Record<string,string>[])=>onChange({...draft,htmlData:{...html,fields:{...html.fields,managedLayout:managedLayoutVersion,managedConfirmed:''},rows:{...html.rows,[key]:rows}}});
 const input=(key:string,label:string,type='text',required=false,fallback='')=><label key={key} className={type==='textarea'?'span-full':undefined}>{label}{required?' *':''}{type==='textarea'?<Textarea aria-label={label} value={v(draft,key,fallback)} maxLength={3000} disabled={disabled} onChange={e=>set(key,e.target.value)}/>:type==='date'?<input type="date" aria-label={label} disabled={disabled} required={required} value={v(draft,key,fallback)} onChange={e=>set(key,e.target.value)}/>:<TextInput aria-label={label} aria-required={required||undefined} value={v(draft,key,fallback)} maxLength={250} disabled={disabled} onChange={e=>set(key,e.target.value)}/>}</label>;
 const table=kind==='sla'?null:specs[kind],rows=kind==='sla'?[]:rowsFor(kind,draft);
 return <>
 <section className="panel padded document-field-card"><h3>ST (opsional)</h3><div className="field-grid">{input('managedSt','Nomor ST')}{input('managedStDate','Tanggal ST','date')}</div></section>
 <section className="panel padded document-field-card"><h3>Pelaksanaan dan hasil</h3><div className="field-grid">
 {kind==='pekerjaan'&&<>{input('executionPeriod','Periode pelaksanaan pekerjaan','text',true)}{input('copies','Jumlah rangkap asli','text',true,'3')}</>}
 {kind==='sla'&&<>{input('totalSla','Total SLA tercapai (%)','text',true)}{input('finalSla','SLA Final (%)','text',true)}{input('evaluation','Evaluasi pencapaian dan pemenuhan target','textarea')}</>}
 {table&&<div className="span-full fields"><strong>{table.title}</strong>{rows.map((row,i)=><div className="field-grid" key={i}>{table.columns.map(([key,label])=><label key={key}>{label} {i+1}{key==='start'?<input aria-label={label+' '+(i+1)} type="date" disabled={disabled} value={row[key]??''} onChange={e=>setRows(table.key,rows.map((r,j)=>j===i?{...r,[key]:e.target.value}:r))}/>:<TextInput aria-label={label+' '+(i+1)} disabled={disabled} maxLength={key==='name'||key==='criteria'?250:3000} value={row[key]??''} onChange={e=>setRows(table.key,rows.map((r,j)=>j===i?{...r,[key]:e.target.value}:r))}/>}</label>)}<Button type="button" className="button compact" disabled={disabled||rows.length===1} onClick={()=>setRows(table.key,rows.filter((_,j)=>j!==i))}>Hapus baris {i+1}</Button></div>)}<Button type="button" className="button compact" disabled={disabled||rows.length>=100} onClick={()=>setRows(table.key,[...rows,{}])}>Tambah baris</Button></div>}
 </div></section>
 <section className="panel padded document-field-card"><h3>Konfirmasi isi</h3><label className="check"><input type="checkbox" disabled={disabled} checked={v(draft,'managedConfirmed')==='yes'} onChange={e=>set('managedConfirmed',e.target.checked?'yes':'')}/> Saya mengonfirmasi isi, pelaksanaan dan persetujuan sesuai fakta aktual.</label></section>
 </>;
}
export function BastManagedPaper({kind,draft,showLogo,savedLogo}:{kind:ManagedKind;draft:BastDraft;showLogo:boolean;savedLogo?:string}){
 const f=draft.fields,logo=useDocumentLogo('bast'),strong=(s?:string)=><strong>{show(s)}</strong>;
 const party=(side:'Pertama'|'Kedua',org:string,name:string,role:string)=><div className="ba-reviewed-party"><p>Nama <span className="ba-reviewed-colon">:</span> {strong(name)}</p><p>Jabatan <span className="ba-reviewed-colon">:</span> {strong(role)}</p><p>Dalam hal ini bertindak untuk dan atas nama {show(org)}, yang selanjutnya disebut PIHAK {side.toUpperCase()}{side==='Pertama'?' dan':'.'}</p></div>;
 const signer=(side:string,org:string,name:string,role:string)=><td><p className="ba-reviewed-signer-heading">PIHAK {side}<br/>{show(org)}</p><div className="ba-reviewed-sign-space"/><p className="ba-reviewed-signer-name">{strong(name)}<br/>{strong(role)}</p></td>;
 const copies=Number(v(draft,'copies','3')),copiesLabel=Number.isInteger(copies)&&copies>0&&copies<=100?copies+' ('+terbilang(copies)+')':'-';
 const pct=(key:string)=>{const n=readPercentage(v(draft,key));return n===null?'-':new Intl.NumberFormat('id-ID',{maximumFractionDigits:2}).format(n)};
 const detailTable=kind==='sla'?null:specs[kind];
 const note=f.details.trim(),attachments=f.attachments.trim();
 return <div className="ba-reviewed ba-managed-reviewed" data-managed-layout={managedLayoutVersion}>
 {showLogo&&<SafeDocumentLogo className="paper-logo" logo={savedLogo??logo} alt="Logo dokumen"/>}
 <table className="ba-reviewed-header" aria-label="Identitas berita acara"><colgroup><col style={{width:'50%'}}/><col style={{width:'50%'}}/></colgroup><tbody><tr><td className="ba-reviewed-title"><h2>BERITA ACARA<br/>{managedTitles[kind]}</h2></td><td rowSpan={2} className="ba-reviewed-refs"><p>SPK: {strong(f.spk)}</p><p>Tanggal: {strong(dateLabel(f.spkDate))}</p><p>ST: {strong(v(draft,'managedSt'))}</p><p>Tanggal: {strong(dateLabel(v(draft,'managedStDate')))}</p><p>PKS: {strong(f.pks)}</p><p>Tanggal: {strong(dateLabel(f.pksDate))}</p></td></tr><tr><td className="ba-reviewed-project"><strong><span className="ba-managed-project-label">NAMA PROYEK:</span><br/>{show(f.work).toUpperCase()}</strong></td></tr></tbody></table>
 <p className="ba-reviewed-opening">Pada hari ini {dayLabel(f.date)}, tanggal {strong(dateLabel(f.date))}, yang bertanda tangan di bawah ini:</p>
 {party('Pertama',f.customer,f.customerSigner,f.customerRole)}{party('Kedua',f.provider,f.providerSigner,f.providerRole)}
 <div className="ba-reviewed-content">
 {kind==='pekerjaan'&&<p className="ba-managed-narrative">PIHAK KEDUA menyatakan bahwa pelaksanaan pekerjaan {show(f.work)} yang diperlukan oleh PIHAK PERTAMA untuk periode {strong(f.periodLabel)} telah dilaksanakan{v(draft,'executionPeriod').trim()&&v(draft,'executionPeriod').trim()!==f.periodLabel.trim()&&<> pada periode pelaksanaan {strong(v(draft,'executionPeriod'))}</>} dengan rincian dan bukti pendukung terlampir.</p>}
 {kind==='onboarding'&&<p className="ba-managed-narrative">PIHAK KEDUA telah melaksanakan penyediaan jasa tenaga ahli untuk pekerjaan {show(f.work)} yang diperlukan oleh PIHAK PERTAMA pada {strong(f.periodLabel)} dengan rincian:</p>}
 {kind==='sla'&&<p className="ba-managed-narrative">Dengan ini menyatakan bahwa PIHAK KEDUA telah melaksanakan pekerjaan {show(f.work)} dengan evaluasi pencapaian Service Level Agreement (SLA) untuk periode {strong(f.periodLabel)}, sebagai berikut:</p>}
 {kind==='pekerjaan'&&note&&<p>{strong(note)}</p>}
 {detailTable&&kind!=='sla'&&<><p className="ba-managed-table-title"><strong>{kind==='onboarding'?'Rincian tenaga ahli yang di-onboard':detailTable.title}</strong></p>
 <table className="ba-managed-detail" aria-label={detailTable.title}><colgroup>{(kind==='pekerjaan'?[8,51,41]:[8,33,35,24]).map((n,i)=><col key={i} style={{width:n+'%'}}/>)}</colgroup><thead><tr><th>No.</th>{detailTable.columns.map(([key,label])=><th key={key}>{label}</th>)}</tr></thead><tbody>{rowsFor(kind,draft).map((row,i)=><tr key={i}><td className="ba-managed-center">{i+1}</td>{detailTable.columns.map(([key])=><td key={key} className={key==='start'?'ba-managed-center':undefined}>{strong(key==='start'?dateLabel(row[key]):row[key])}</td>)}</tr>)}</tbody></table></>}
 {kind==='sla'&&<><p className="ba-managed-table-title"><strong>Evaluasi pencapaian SLA</strong></p><table className="ba-managed-detail" aria-label="Evaluasi pencapaian SLA"><colgroup><col style={{width:'68%'}}/><col style={{width:'32%'}}/></colgroup><thead><tr><th>Keterangan</th><th>SLA tercapai (%)</th></tr></thead><tbody><tr><td>Total SLA tercapai</td><td className="ba-managed-right">{strong(pct('totalSla'))}</td></tr><tr><td>SLA Final</td><td className="ba-managed-right">{strong(pct('finalSla'))}</td></tr></tbody></table>{v(draft,'evaluation').trim()&&<p>{strong(v(draft,'evaluation'))}</p>}</>}
 {kind!=='pekerjaan'&&note&&<p>{strong(note)}</p>}
 {attachments&&attachments!==note&&<p>Lampiran: {strong(attachments)}</p>}
 </div>
 <p className="ba-reviewed-close">{kind==='pekerjaan'?<>Berita Acara ini dibuat dalam rangkap {strong(copiesLabel)} asli dan masing-masing mempunyai kekuatan hukum yang sama setelah ditandatangani oleh wakil sah masing-masing pihak.</>:<>Demikian Berita Acara ini dibuat dan ditandatangani di {strong(f.city)} pada tanggal tersebut di atas dalam rangkap secukupnya untuk dipergunakan {kind==='sla'?'semestinya':'seperlunya'}.</>}</p>
 <table className="ba-reviewed-signatures assignment-signature" aria-label="Penandatanganan"><tbody><tr>{signer('PERTAMA',f.customer,f.customerSigner,f.customerRole)}{signer('KEDUA',f.provider,f.providerSigner,f.providerRole)}</tr></tbody></table>
 </div>;
}
