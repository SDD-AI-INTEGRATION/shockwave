import React,{useRef} from 'react';
import {createRoot} from 'react-dom/client';
import {DocumentPreview,DocumentWorkspace} from '../../apps/web/src/document-workspace';
import {LessonPaper} from '../../apps/web/src/lesson-learned-document';
import {MomDocumentContents} from '../../apps/web/src/mom-document';
import '../../apps/web/src/styles.css';
import '../../apps/web/src/lesson-learned.css';
import '../../apps/web/src/bast-reference-paper.css';
const kind=new URLSearchParams(location.search).get('kind')??'assignment';
function Fixture(){
  const paper=useRef<HTMLElement>(null);
  const pixel='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jP1sAAAAASUVORK5CYII=';
  if(kind==='layout-lesson')return <DocumentPreview paper={paper}><LessonPaper paper={paper} logo="" data={{
    projectId:'synthetic',projectName:'Synthetic project',preparedByName:'QA Writer',projectManagerName:'QA PM',
    documentDate:'2026-01-01',numberMode:'Otomatis',number:'',categories:[{id:'a',name:'QA',items:[{id:'b',prompt:'Synthetic QA question',answer:'YES'}]}],
    description:'Synthetic lessons learned',signatures:{prepared:pixel},layout:{font:'Arial',size:11,margin:25.4,showLogo:false}
  }}/></DocumentPreview>;
  if(kind==='layout-mom')return <DocumentPreview paper={paper}><article className="paper mom-paper" ref={paper} style={{padding:'25.4mm'}} data-page-margin={25.4}>
    <MomDocumentContents data={{logo:'',fields:{letterhead:'DO NOT SHOW COMPANY',numberMode:'Otomatis',writer:'QA Writer',manager:'QA Manager'},followups:[],signatures:{writer:pixel}}}/>
  </article></DocumentPreview>;
  if(kind==='layout-risk')return <DocumentPreview paper={paper}><article className="paper risk-paper" ref={paper} style={{padding:'25.4mm'}} data-page-margin={25.4}>
    <header className="document-letterhead"><h2>Risk</h2></header>
    <table className="risk-register-paper-table"><colgroup>{[5,22,14,16,19,24].map((width,i)=><col key={i} style={{width:width+'%'}}/>)}</colgroup>
    <thead><tr>{['No','Identifikasi','Klasifikasi','Keparahan','Probabilitas','Tindak lanjut'].map(label=><th key={label}>{label}</th>)}</tr></thead>
    <tbody><tr>{['1','Risk','LongClassification','Sangat Tinggi','Sangat Tinggi','LongResponseText'].map((value,i)=><td key={i}>{i===3||i===4?<span className="pill pill-red">{value}</span>:value}</td>)}</tr></tbody></table>
    <div className="signature-preview"><div>QA Writer<div className="paper-signature-space"><img src={pixel}/></div><p>QA Name</p></div><div>QA PM<div className="paper-signature-space"/><p>QA Name 2</p></div></div>
  </article></DocumentPreview>;
  if(kind==='layout-assignment')return <DocumentPreview paper={paper}><article className="paper assignment-paper" ref={paper} style={{padding:'25.4mm'}} data-page-margin={25.4}>
    <header className="document-letterhead"><h2>Assignment</h2></header>
    {['green','amber','red'].map((color,i)=><p key={color}><span className={'paper-classification paper-classification-'+color}>{['Kecil','Sedang','Besar'][i]}</span></p>)}
    <div className="assignment-signature"><p>QA City</p><div className="signature-space"><div className="paper-signature-space"/><p>QA Name</p></div></div>
  </article></DocumentPreview>;
  if(kind==='scroll')return <main style={{padding:24}}>
    <header style={{height:210}}><h1>Fictional editor scroll regression</h1></header>
    <DocumentWorkspace userId="synthetic-scroll" preview={<DocumentPreview paper={paper}>
      <article className="paper assignment-paper" ref={paper} data-page-margin={25.4} style={{padding:'25.4mm'}}>
        <h2>Page one</h2><p>Synthetic content</p>
        <section data-document-page-break><h2>Page two</h2><p>More synthetic content</p></section>
      </article>
    </DocumentPreview>}>
      <form>{Array.from({length:38},(_,index)=><label key={index} style={{display:'block',marginBottom:24}}>Field {index+1}<input placeholder={'Synthetic field '+(index+1)}/></label>)}</form>
    </DocumentWorkspace>
  </main>;
  const fixed=kind==='fixed-ba';
  const saved=kind==='saved';
  const ordinaryClass=kind==='meeting'?'formal-paper':kind==='saved'?'mom-paper':kind==='fixed-ba'?'bast-paper':kind==='weekly'?'weekly-paper weekly-landscape':kind+'-paper';
  const layout=kind==='meeting'?undefined:{fontFamily:saved?'Georgia':'Arial',fontSize:saved?'13pt':fixed?'9pt':'11pt',padding:'25.4mm'};
  const contents=<>
    <header className={fixed?'ba-source-title':kind==='lesson'?'lesson-paper-header':'document-letterhead'}><h2 data-test="title">Synthetic document title</h2><p data-test="number">Document number QA-0001</p></header>
    <section className="paper-section">
      <h3 data-test="subheading">Synthetic section</h3>
      <div className={kind==='mom'||saved?'mom-result':kind==='bast'?'bast-body':'paper-fields'}>
        <p data-test="body">Synthetic body text for ordinary preview typography.</p>
        <h4 data-test="subheading4">Synthetic subsection</h4>
        <ul><li data-test="list">Synthetic list item</li></ul>
        <table className={kind==='risk'?'risk-register-paper-table':kind==='lesson'?'lesson-paper-checklist':'paper-facts'}><thead><tr><th data-test="table-header">Header</th></tr></thead><tbody>
          {kind==='lesson'&&<tr className="lesson-paper-category"><th data-test="category">Synthetic category</th></tr>}
          <tr><td data-test="table-body">Synthetic table cell</td></tr></tbody></table>
      </div>
    </section>
    {kind==='meeting'&&<footer className="paper-footer">Synthetic footer</footer>}
  </>;
  return <div className="preview-layout"><DocumentPreview paper={paper} className={kind==='mom'||saved?'mom-paper-stage':''} landscape={kind==='weekly'}>
    <article ref={paper} className={'paper '+ordinaryClass} data-page-margin={kind==='meeting'?undefined:25.4}
      data-page-orientation={kind==='weekly'?'landscape':'portrait'} style={layout}>{contents}</article>
  </DocumentPreview></div>;
}
createRoot(document.getElementById('root')!).render(<Fixture/>);
