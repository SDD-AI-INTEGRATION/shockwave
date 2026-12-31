import React,{useRef} from 'react';
import {createRoot} from 'react-dom/client';
import {BastCompliancePaper,isReviewedComplianceKind,withComplianceMarker,complianceIssues} from '../../apps/web/src/bast-compliance-approved';
import {sampleBastDraft,type BastKind} from '../../apps/web/src/bast-templates';
import {DocumentPreview} from '../../apps/web/src/document-workspace';
import {paperLayout} from '../../apps/web/src/document-layout';
import '../../apps/web/src/styles.css';
(window as any).complianceWord=async()=>{const {buildReviewedSoftwareWord}=await import('../../apps/web/src/bast-software-word');const {default:JSZip}=await import('jszip');const blob=await buildReviewedSoftwareWord(document.querySelector<HTMLElement>('.document-page-source article')!,'QA');return (await JSZip.loadAsync(await blob.arrayBuffer())).file('word/document.xml')!.async('string');};
function App(){const kind=(new URLSearchParams(location.search).get('kind')||'verifikasi') as BastKind;if(!isReviewedComplianceKind(kind))throw Error('invalid kind');const paper=useRef<HTMLElement>(null),draft=withComplianceMarker(sampleBastDraft(kind));draft.fields={...draft.fields,work:'Proyek Contoh PDN TKDN',location:'Kantor Pelanggan Contoh, Jakarta',date:'2026-12-31',periodLabel:'Desember 2026',provider:'PT Vendor Contoh',providerSigner:'Nina QA',providerRole:'Manajer Layanan',address:'Alamat Penyedia Contoh',commitment:'40',final:'50',progress:'70',interim:'35',attachments:'Lampiran QA'};
draft.htmlData={version:1,fields:{complianceLayout:'reviewed-v1',complianceConfirmed:'yes',achievement:'45'},rows:{}};
(window as any).complianceIssues=()=>complianceIssues(kind,draft);
return <DocumentPreview paper={paper}><article ref={paper} className="paper bast-paper bast-reviewed-paper" {...paperLayout({font:'Arial',size:11,margin:25.4,showLogo:false})}><BastCompliancePaper kind={kind} draft={draft} showLogo={false}/></article></DocumentPreview>;}
createRoot(document.getElementById('root')!).render(<App/>);
