import React,{useRef} from 'react';
import {createRoot} from 'react-dom/client';
import {BastSoftwarePaper, isReviewedSoftwareKind, withSoftwareMarker} from '../../apps/web/src/bast-software-approved';
import {sampleBastDraft, type BastKind} from '../../apps/web/src/bast-templates';
import {DocumentPreview} from '../../apps/web/src/document-workspace';
import {paperLayout} from '../../apps/web/src/document-layout';
import '../../apps/web/src/styles.css';
(window as any).reviewedWordXml=async()=>{
 const {buildReviewedSoftwareWord}=await import('../../apps/web/src/bast-software-word');
 const {default:JSZip}=await import('jszip');
 const article=document.querySelector<HTMLElement>('.document-page-source article')!;
 const blob=await buildReviewedSoftwareWord(article,'QA');
 const zip=await JSZip.loadAsync(await blob.arrayBuffer());
 return zip.file('word/document.xml')!.async('string');
};
function App(){
 const kind=(new URLSearchParams(location.search).get('kind')||'sit') as BastKind;
 if(!isReviewedSoftwareKind(kind))throw Error('invalid kind');
 const paper=useRef<HTMLElement>(null);const draft=withSoftwareMarker(sampleBastDraft(kind));
 draft.fields={...draft.fields,work:'Portal Aplikasi Contoh',customer:'PT Pelanggan Contoh',provider:'PT Penyedia Contoh',attachments:''};
 draft.htmlData={version:1,fields:{softwareLayout:'reviewed-v1',softwareConfirmed:'yes',softwareParticipants:'Divisi Teknologi dan Operasional',softwareSupportTeam:'Tim Implementasi',softwareSt:'ST-001',softwareStDate:'2026-11-13',softwareFsdDocument:'FSD Portal',softwareFsdReview:'Diterima sesuai kebutuhan.',softwareSystem:'Portal Aplikasi',softwareEnvironment:'production',softwareReport:'Laporan PIR',softwareReportIssuer:'Divisi Teknologi',softwareTrainingStart:'2026-11-16',softwareTrainingLocation:'Jakarta',softwareTrainer:'Tim Pelatihan',softwareTrainingNotes:'Peserta memahami materi.',softwareCopies:'3'},rows:{softwareActivities:[{activity:'Pengenalan dan pengoperasian aplikasi'},{activity:'Uji skenario dan diskusi pengguna'}]}};
 if(new URLSearchParams(location.search).has('long'))draft.htmlData.rows.softwareActivities=Array.from({length:35},(_,i)=>({activity:'Kegiatan SIT '+(i+1)+': skenario pengujian dengan hasil dan catatan yang lengkap.'}));
 return <DocumentPreview paper={paper}><article ref={paper} className="paper bast-paper bast-reviewed-paper" {...paperLayout({font:'Arial',size:11,margin:25.4,showLogo:false})}><BastSoftwarePaper kind={kind} draft={draft} showLogo={false}/></article></DocumentPreview>;
}
createRoot(document.getElementById('root')!).render(<App/>);