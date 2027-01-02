import {TextInput,Textarea} from './form-controls';
import {SafeDocumentLogo} from './safe-document-logo';
import {useDocumentLogo} from './document-branding';
import {readPercentage,percentLabel,type BastDraft,type BastKind,type BastFields} from './bast-templates';
import {emptyBastHtmlData} from './bast-html-source';
import './bast-software-approved.css';
import './bast-compliance-approved.css';

export const complianceLayoutVersion='reviewed-v1';
export const complianceTitles={verifikasi:'PERNYATAAN VERIFIKASI AKHIR PDN',capaianTkdn:'PERNYATAAN VERIFIKASI AKHIR TKDN',monitoring:'LAPORAN MONITORING CAPAIAN PDN',monitoringTkdn:'LAPORAN MONITORING CAPAIAN TKDN'} as const;
export type ComplianceKind=keyof typeof complianceTitles;
export const isReviewedComplianceKind=(kind:BastKind):kind is ComplianceKind=>Object.hasOwn(complianceTitles,kind);
export const complianceFinal=(kind:ComplianceKind)=>kind==='verifikasi'||kind==='capaianTkdn';
export const complianceSubject=(kind:ComplianceKind)=>kind==='monitoringTkdn'||kind==='capaianTkdn'?'TKDN':'PDN';
export const complianceMarker=(draft:BastDraft)=>draft.htmlData?.fields.complianceLayout===complianceLayoutVersion;
export function withComplianceMarker(draft:BastDraft):BastDraft{
 const html=draft.htmlData??emptyBastHtmlData();
 return {...draft,htmlData:{...html,fields:{...html.fields,complianceLayout:complianceLayoutVersion}}};
}
export function complianceRequired(kind:ComplianceKind):Array<keyof BastFields>{
 return ['work','date','city','location','provider','providerSigner','providerRole','address','commitment',...(complianceFinal(kind)?['final' as const]:['progress' as const,'interim' as const]),...(kind==='verifikasi'?['progress' as const,'periodLabel' as const]:[])];
}
const value=(draft:BastDraft,key:string)=>draft.htmlData?.fields[key]??'';
const shown=(v?:string)=>v?.trim()||'-';
const validDate=(raw:string)=>!raw||/^\d{4}-\d{2}-\d{2}$/.test(raw)&&!Number.isNaN(Date.parse(raw+'T00:00:00Z'))&&new Date(raw+'T00:00:00Z').toISOString().slice(0,10)===raw;
const date=(raw:string)=>raw&&validDate(raw)?new Intl.DateTimeFormat('id-ID',{day:'numeric',month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(raw+'T00:00:00Z')):'-';
const weekday=(raw:string)=>raw&&validDate(raw)?new Intl.DateTimeFormat('id-ID',{weekday:'long',timeZone:'UTC'}).format(new Date(raw+'T00:00:00Z')):'-';
const fmt=new Intl.NumberFormat('id-ID',{maximumFractionDigits:2});
export function tkdnRelativeComparison(commitment:string,result:string,manual:string){
 const base=readPercentage(commitment),actual=readPercentage(result);
 if(base===null||actual===null)return '-';
 if(base===0)return shown(manual);
 if(base===actual)return 'Nilai TKDN hasil verifikasi akhir setara dengan TKDN komitmen.';
 const delta=Math.abs((actual-base)/base*100);
 return 'Nilai TKDN hasil verifikasi akhir '+(actual>base?'lebih tinggi':'lebih rendah')+' sebesar '+fmt.format(delta)+'% dibandingkan nilai TKDN komitmen.';
}
export function complianceIssues(kind:ComplianceKind,draft:BastDraft,requireConfirmation=true){
 const f=draft.fields,issues:string[]=[];
 if(!validDate(f.date))issues.push('Periksa tanggal dokumen');
 if(complianceFinal(kind))for(const [label,no,dt] of [['SPK',f.spk,f.spkDate],['PKS',f.pks,f.pksDate]]){
  if(Boolean(no.trim())!==Boolean(dt.trim()))issues.push('Lengkapi pasangan nomor dan tanggal '+label);
  if(!validDate(dt))issues.push('Periksa tanggal '+label);
 }
 if(kind==='verifikasi'&&readPercentage(value(draft,'achievement'))===null)issues.push('Periksa nilai PDN capaian (0-100)');
 if(kind==='capaianTkdn'&&readPercentage(f.commitment)===0&&!value(draft,'tkdnZeroComparison').trim())issues.push('Komitmen nol: konfirmasi narasi perbandingan secara manual');
 if(requireConfirmation&&value(draft,'complianceConfirmed')!=='yes')issues.push('Konfirmasi isi dan data sesuai fakta aktual');
 return issues;
}
export function BastComplianceFields({kind,draft,disabled,onChange}:{kind:ComplianceKind;draft:BastDraft;disabled:boolean;onChange:(draft:BastDraft)=>void}){
 const html=draft.htmlData??emptyBastHtmlData();
 const set=(key:string,v:string)=>onChange({...draft,htmlData:{...html,fields:{...html.fields,complianceLayout:complianceLayoutVersion,...(key==='complianceConfirmed'?{}:{complianceConfirmed:''}),[key]:v}}});
 return <>
 {kind==='verifikasi'&&<section className="panel padded document-field-card"><h3>Nilai capaian PDN</h3><label>Nilai PDN capaian akhir (%) *<TextInput aria-label="Nilai PDN capaian akhir (%)" inputMode="decimal" maxLength={10} disabled={disabled} value={value(draft,'achievement')} onChange={e=>set('achievement',e.target.value)}/></label></section>}
 {kind==='capaianTkdn'&&<section className="panel padded document-field-card"><h3>Perbandingan dengan komitmen</h3>{readPercentage(draft.fields.commitment)===0?<label>Narasi perbandingan (komitmen nol) *<Textarea aria-label="Narasi perbandingan (komitmen nol)" disabled={disabled} maxLength={3000} value={value(draft,'tkdnZeroComparison')} onChange={e=>set('tkdnZeroComparison',e.target.value)}/></label>:<p>{tkdnRelativeComparison(draft.fields.commitment,draft.fields.final,'')}</p>}</section>}
 <section className="panel padded document-field-card"><h3>Konfirmasi isi</h3><label className="check"><input type="checkbox" disabled={disabled} checked={value(draft,'complianceConfirmed')==='yes'} onChange={e=>set('complianceConfirmed',e.target.checked?'yes':'')}/> Saya mengonfirmasi isi, pelaksanaan dan hasil sesuai fakta aktual.</label></section>
 </>;
}
export function BastCompliancePaper({kind,draft,showLogo,savedLogo}:{kind:ComplianceKind;draft:BastDraft;showLogo:boolean;savedLogo?:string}){
 const f=draft.fields,logo=useDocumentLogo('bast'),subject=complianceSubject(kind),final=complianceFinal(kind),strong=(v?:string)=><strong>{shown(v)}</strong>;
 const items=final?<><p className="ba-compliance-numbered">a. Nilai {subject} Komitmen sebesar {strong(percentLabel(f.commitment))}.</p><p className="ba-compliance-numbered">b. Nilai {subject} Hasil Verifikasi Akhir sebesar {strong(percentLabel(f.final))}.</p>{kind==='verifikasi'?<p className="ba-compliance-numbered">c. Pada saat progres pekerjaan {strong(percentLabel(f.progress))}, maka nilai PDN capaian sebesar {strong(percentLabel(value(draft,'achievement')))}.</p>:<p className="ba-compliance-numbered">c. {readPercentage(f.commitment)===0?strong(tkdnRelativeComparison(f.commitment,f.final,value(draft,'tkdnZeroComparison'))):tkdnRelativeComparison(f.commitment,f.final,value(draft,'tkdnZeroComparison'))}</p>}</>:<><p className="ba-compliance-numbered">a. Nilai {subject} Komitmen sebesar {strong(percentLabel(f.commitment))}.</p><p className="ba-compliance-numbered">b. Pada saat progres pekerjaan {strong(percentLabel(f.progress))}, maka nilai {subject} capaian sementara sebesar {strong(percentLabel(f.interim))}.</p></>;
 return <div className="ba-reviewed ba-compliance-reviewed" data-compliance-layout={complianceLayoutVersion}>
 {showLogo&&<SafeDocumentLogo className="paper-logo" logo={savedLogo??logo} alt="Logo dokumen"/>}
 <table className="ba-reviewed-header" aria-label="Identitas berita acara"><colgroup><col style={{width:'60%'}}/><col style={{width:'40%'}}/></colgroup><tbody><tr><td className="ba-reviewed-title"><h2>{complianceTitles[kind]}</h2></td><td rowSpan={2} className="ba-reviewed-refs">{final?<><p>SPK: {strong(f.spk)}</p><p>Tanggal: {strong(date(f.spkDate))}</p><p>PKS: {strong(f.pks)}</p><p>Tanggal: {strong(date(f.pksDate))}</p></>:<p>Tanggal: {strong(date(f.date))}</p>}<p>Lampiran: {strong(f.attachments)}</p></td></tr><tr><td className="ba-reviewed-project"><p className="ba-compliance-project-label">NAMA PROYEK:</p><p className="ba-compliance-project-name">{strong(shown(f.work).toUpperCase())}</p><p className="ba-compliance-project-label ba-compliance-location-label">LOKASI PEKERJAAN:</p><p className="ba-compliance-location">{shown(f.location)}</p></td></tr></tbody></table>
 <p className="ba-reviewed-opening">Pada hari ini {weekday(f.date)}, tanggal {strong(date(f.date))}, yang bertanda tangan di bawah ini:</p>
 <div className="ba-compliance-identity"><p><span>Nama</span> : {strong(f.providerSigner)}</p><p><span>Jabatan</span> : {strong(f.providerRole)}</p><p><span>Perusahaan</span> : {shown(f.provider)}</p><p><span>Alamat</span> : {shown(f.address)}</p></div>
 <div className="ba-reviewed-content">
 {final?<><p>Dengan ini menyatakan:</p><p className="ba-managed-narrative">1. Setelah dilakukan Verifikasi Akhir {subject} untuk Nama Pekerjaan {shown(f.work)}{kind==='verifikasi'&&<> pada periode {strong(f.periodLabel)}</>} oleh {shown(f.provider)} maka diperoleh hasil sebagai berikut:</p>{items}<p className="ba-managed-narrative">2. {shown(f.provider)} menyatakan bahwa Verifikasi Akhir Capaian {subject} telah selesai dilaksanakan sah sesuai dengan prosedur dan ketentuan yang berlaku.</p></>:<><p className="ba-managed-narrative">Dengan ini menyatakan telah dilakukan Monitoring Capaian {subject} untuk Nama Pekerjaan {shown(f.work)} oleh {shown(f.provider)} maka diperoleh hasil sebagai berikut:</p>{items}</>}
 </div>
 <p className="ba-reviewed-close ba-managed-narrative">Demikian {kind==='verifikasi'?'Pernyataan Verifikasi Akhir PDN':kind==='capaianTkdn'?'Berita Acara':'Laporan'} ini dibuat dan ditandatangani di {strong(f.city)} pada tanggal tersebut di atas dalam rangkap secukupnya untuk dapat dipergunakan seperlunya.</p>
 <table className="ba-reviewed-signatures ba-compliance-signature" aria-label="Penandatanganan"><tbody><tr><td><p className="ba-reviewed-signer-heading"><strong>Penyedia Barang dan/atau Jasa</strong><br/><span>{shown(f.provider)}</span></p><div className="ba-reviewed-sign-space"/><p className="ba-reviewed-signer-name">{strong(f.providerSigner)}<br/>{strong(f.providerRole)}</p></td></tr></tbody></table>
 </div>;
}
