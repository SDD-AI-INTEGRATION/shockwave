import React,{useState} from 'react';
import {createRoot} from 'react-dom/client';
import {LessonLearned} from '../../apps/web/src/lesson-learned';
import {Documents} from '../../apps/web/src/modules';
import {Bast} from '../../apps/web/src/bast';
import {DocumentBrandingContext} from '../../apps/web/src/document-branding';
import {defaultDocumentBranding,type DocumentBranding} from '../../packages/shared/document-branding';
import {lessonWord,lessonExcel} from '../../apps/web/src/lesson-learned-document';
import '../../apps/web/src/styles.css';
const user={id:'qa',name:'QA Author',email:'qa@example.test',nik:'QA',role:'SUPER_ADMIN' as const,locked:false,disabled:false,demo:false};
(window as any).buildLessonFiles=async(data:any,logo:string)=>{
  const [word,excel]=await Promise.all([lessonWord(data,logo),lessonExcel(data,logo)]);
  return {word:Array.from(new Uint8Array(await word.arrayBuffer())),excel:Array.from(new Uint8Array(await excel.arrayBuffer()))};
}
(window as any).bastWordXml=async()=>{
 const paper=document.querySelector<HTMLElement>('.document-page-source article.bast-paper')!;
 const {default:JSZip}=await import('jszip');
 const blob=paper.querySelector('.ba-reviewed')?await (await import('../../apps/web/src/bast-software-word')).buildReviewedSoftwareWord(paper,'QA'):await (await import('../../apps/web/src/document-export')).buildDocumentWord(paper);
 return (await JSZip.loadAsync(await blob.arrayBuffer())).file('word/document.xml')!.async('string');
};
function App(){
 const [branding,setBranding]=useState<DocumentBranding>(defaultDocumentBranding);
 return <DocumentBrandingContext.Provider value={{branding,update:async(scope,logo)=>{
   (window as any).qaLogo=logo;(window as any).qaLogoScope=scope;
   setBranding(current=>scope==='global'?{...current,global:logo}:{...current,menus:{...current.menus,[scope]:logo}});
 }}}>
   {location.search.includes('kind=assignment')?<Documents kind="assignment" projects={[]} user={user} notify={()=>{}}/>:
     location.search.includes('kind=bast')?<Bast projects={[]} userId={user.id} allowLogoChange canCreate canUpdate canDelete notify={()=>{}}/>:
     <LessonLearned user={user} notify={()=>{}}/>}
 </DocumentBrandingContext.Provider>;
}
createRoot(document.getElementById('root')!).render(<App/>);
