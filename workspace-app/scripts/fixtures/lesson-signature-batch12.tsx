import React,{useRef} from 'react';
import {createRoot} from 'react-dom/client';
import {DocumentPreview} from '../../apps/web/src/document-workspace';
import {LessonPaper} from '../../apps/web/src/lesson-learned-document';
import '../../apps/web/src/styles.css';
import '../../apps/web/src/lesson-learned.css';
const params=new URLSearchParams(location.search);
const pixel='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jP1sAAAAASUVORK5CYII=';
function Fixture(){
  const paper=useRef<HTMLElement>(null);
  const legacy=params.get('legacy')==='yes';
  const signed=params.get('image')==='yes';
  const data={projectId:'synthetic',projectName:'QA Project',preparedByName:'QA Writer',projectManagerName:'QA Historical Manager',
    documentDate:'2027-01-14',place:'QA Place',numberMode:'Otomatis' as const,number:'QA-LL',
    ...(legacy?{}:{signatureMode:'manager' as const}),
    categories:[{id:'qa-cat',name:'QA Category',items:[{id:'qa-item',prompt:'QA question',answer:'YES' as const}]}],
    description:'QA description line one.\nQA description line two.',
    signatures:signed?{manager:pixel,...(legacy?{prepared:pixel}:{})}:{},
    layout:{font:'Arial',size:11,margin:25.4,showLogo:false}};
  return <DocumentPreview paper={paper}><LessonPaper paper={paper} logo="" data={data}/></DocumentPreview>;
}
createRoot(document.getElementById('root')!).render(<Fixture/>);
