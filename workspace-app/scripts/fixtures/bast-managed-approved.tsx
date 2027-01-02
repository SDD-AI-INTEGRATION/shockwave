import React,{useRef} from 'react';
import {createRoot} from 'react-dom/client';
import {BastManagedPaper,isReviewedManagedKind,withManagedMarker,managedIssues} from '../../apps/web/src/bast-managed-approved';
import {sampleBastDraft,type BastKind} from '../../apps/web/src/bast-templates';
import {DocumentPreview} from '../../apps/web/src/document-workspace';
import {paperLayout} from '../../apps/web/src/document-layout';
import '../../apps/web/src/styles.css';
(window as any).managedWordXml=async()=>{
 const {buildReviewedSoftwareWord}=await import('../../apps/web/src/bast-software-word');
 const {default:JSZip}=await import('jszip');
 const article=document.querySelector<HTMLElement>('.document-page-source article')!;
 const blob=await buildReviewedSoftwareWord(article,'QA Managed');
 const zip=await JSZip.loadAsync(await blob.arrayBuffer());
 return zip.file('word/document.xml')!.async('string');
};
function App(){
 const kind=(new URLSearchParams(location.search).get('kind')||'sla') as BastKind;
 if(!isReviewedManagedKind(kind))throw Error('invalid kind');
 const paper=useRef<HTMLElement>(null),draft=withManagedMarker(sampleBastDraft(kind));
 draft.fields={...draft.fields,work:'Proyek Layanan Terkelola Contoh',date:'2026-12-30',periodLabel:'Desember 2026',customer:'PT Klien Contoh',customerSigner:'Ari QA',customerRole:'Kepala TI',provider:'PT Vendor Contoh',providerSigner:'Nina QA',providerRole:'Manajer Layanan',attachments:'',details:'Rincian pelaksanaan dan bukti pendukung (data contoh).'};
 draft.htmlData={version:1,fields:{managedLayout:'reviewed-v1',managedConfirmed:'yes',managedSt:'ST/DEMO/2026-001',managedStDate:'2026-07-25',executionPeriod:'November - Desember 2026',copies:'3',totalSla:'99,5',finalSla:'97',evaluation:'Evaluasi pencapaian SLA (contoh).'},rows:{managedWorkRows:[{description:'Layanan periode Desember',result:'Rincian pekerjaan contoh'}],staff:[{criteria:'Tenaga ahli layanan',name:'Personel Contoh A',start:'2026-12-01'},{criteria:'Petugas layanan',name:'Personel Contoh B',start:'2026-12-02'}]}};
 if(new URLSearchParams(location.search).has('long'))draft.htmlData.rows.staff=Array.from({length:35},(_,i)=>({criteria:'Tenaga ahli layanan',name:'Personel '+(i+1),start:'2026-12-01'}));
 (window as any).managedIssues=()=>managedIssues(kind,draft);
 return <DocumentPreview paper={paper}><article ref={paper} className="paper bast-paper bast-reviewed-paper" {...paperLayout({font:'Arial',size:11,margin:25.4,showLogo:false})}><BastManagedPaper kind={kind} draft={draft} showLogo={false}/></article></DocumentPreview>;
}
createRoot(document.getElementById('root')!).render(<App/>);
