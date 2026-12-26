import React,{useRef} from 'react';
import {createRoot} from 'react-dom/client';
import {flushSync} from 'react-dom';
import {SafeDocumentLogo,documentLogoPng,awaitDocumentLogos} from '../../apps/web/src/safe-document-logo';
import {DocumentBrandingContext} from '../../apps/web/src/document-branding';
import {DocumentSettings} from '../../apps/web/src/document-identity-settings';
import {AssistantRevenueExport} from '../../apps/web/src/assistant-reports';
import {BastReferencePaper} from '../../apps/web/src/bast-reference-paper';
import {Bast} from '../../apps/web/src/bast';
import {newBastDraft} from '../../apps/web/src/bast-templates';
import {WeeklyReportDocument} from '../../apps/web/src/weekly-report';
import {MomDocumentContents} from '../../apps/web/src/mom-document';
import {LessonPaper,lessonWord,lessonExcel} from '../../apps/web/src/lesson-learned-document';
import {Documents} from '../../apps/web/src/modules';
import {buildDocumentPdf} from '../../apps/web/src/document-export';
import '../../apps/web/src/styles.css';
import '../../apps/web/src/lesson-learned.css';
const user={id:'fixture',name:'QA User',email:'qa@example.test',nik:'QA',role:'SUPER_ADMIN',locked:false,disabled:false,demo:false} as any;
const layout={font:'Arial',size:11,margin:25.4,showLogo:true} as const;
const lesson={projectId:'qa',projectName:'QA project',preparedByName:'QA PM',projectManagerName:'QA PM',documentDate:'2027-01-14',
  signatureMode:'manager',categories:[{id:'qa',name:'QA',items:[{id:'q',prompt:'QA question',answer:'YES'}]}],description:'QA description',layout} as any;
const metrics={week:0,dates:['2027-01-14'],plan:[0],actual:[0],reportedWeeks:[true],gantt:[],activities:[],issues:[],notes:''};
const originalFetch=window.fetch.bind(window);
window.fetch=async(input,init)=>{
  const url=String(input);
  if(!url.includes('/api/'))return originalFetch(input,init);
  if(init?.method&&init.method!=='GET')throw Error('Fixture refuses writes.');
  if(url.includes('/document-identity'))return Response.json({companyName:'QA',companyAddress:'QA',companyEmail:'qa@example.test',description:''});
  if(url.includes('/document-directory'))return Response.json([{pm:[],authors:[],signers:[]}]);
  return Response.json([]);
};
function Fixture({logo,kind}:{logo:string;kind:string}){
  const weekly=useRef<HTMLElement>(null),paper=useRef<HTMLElement>(null);
  return <DocumentBrandingContext.Provider value={{branding:{global:logo,menus:{}},update:async()=>{throw Error('Fixture refuses changes.')}}}>
    {kind==='single'?<article ref={paper} className="paper" data-page-margin="25.4"><h2>Logo fixture</h2><SafeDocumentLogo logo={logo} className="paper-logo" alt="QA logo"/></article>:
    kind==='documents'?<Documents kind="risk" projects={[]} user={user} notify={()=>{}}/>:
    kind==='bast'?<Bast projects={[]} userId="fixture" allowLogoChange canCreate canUpdate canDelete notify={()=>{}}/>:
    <div id="module-logos">
      <div data-sink="settings"><DocumentSettings/></div>
      <div data-sink="assistant"><AssistantRevenueExport report={{year:2027,title:'QA revenue',format:'PDF',plan:0,recorded:0,estimated:0,estimatedCount:0,rows:[]} as any}/></div>
      <div data-sink="infra"><BastReferencePaper kind="bast1" draft={newBastDraft('bast1')} showLogo savedLogo={logo}/></div>
      <div data-sink="managed"><BastReferencePaper kind="onboarding" draft={newBastDraft('onboarding')} showLogo savedLogo={logo}/></div>
      <div data-sink="software"><BastReferencePaper kind="uat" draft={newBastDraft('uat')} showLogo savedLogo={logo}/></div>
      <div data-sink="compliance"><BastReferencePaper kind="monitoring" draft={newBastDraft('monitoring')} showLogo savedLogo={logo}/></div>
      <div data-sink="weekly"><WeeklyReportDocument project="QA" metrics={metrics} paper={weekly} logo={logo} layout={layout}/></div>
      <div data-sink="mom"><MomDocumentContents data={{logo,fields:{purpose:'QA'},followups:[],signatures:{},photos:[]} as any}/></div>
      <div data-sink="lesson"><LessonPaper data={lesson} logo={logo} paper={paper}/></div>
    </div>}
  </DocumentBrandingContext.Provider>;
}
const root=createRoot(document.getElementById('root')!);
(window as any).renderLogo=(logo:string,kind='all')=>flushSync(()=>root.render(<Fixture key={kind} logo={logo} kind={kind}/>));
(window as any).makeLogo=(mime:string)=>{const canvas=document.createElement('canvas');canvas.width=90;canvas.height=45;const c=canvas.getContext('2d')!;c.fillStyle='#1367be';c.fillRect(0,0,90,45);return canvas.toDataURL(mime,.9)};
(window as any).safeLogo=async(value:string)=>Boolean(await documentLogoPng(value));
(window as any).waitLogos=async()=>awaitDocumentLogos(document.getElementById('root')!);
(window as any).safeExports=async(value:string)=>await Promise.all([lessonWord(lesson,value),lessonExcel(lesson,value)].map(async task=>Array.from(new Uint8Array(await (await task).arrayBuffer()))));
(window as any).safePdf=async(value:string)=>{(window as any).renderLogo(value,'single');const block=document.querySelector('article')!;const pdf=await buildDocumentPdf(block,'QA');return {bytes:Array.from(new Uint8Array(await pdf.arrayBuffer()).slice(0,5)),src:block.querySelector('img')?.src??''}};
(window as any).renderLogo('','single');
