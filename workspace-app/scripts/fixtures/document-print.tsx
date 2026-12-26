import React,{useRef,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {DocumentPrint} from '../../apps/web/src/document-export';
import '../../apps/web/src/styles.css';

function Fixture(){
  const paper=useRef<HTMLElement>(null);
  const [value,setValue]=useState('');
  const [error,setError]=useState('');
  const broken=new URLSearchParams(location.search).has('broken');
  return <>
    <label>Synthetic input<input value={value} onChange={event=>setValue(event.target.value)}/></label>
    <DocumentPrint paper={paper} name="Synthetic print QA" onError={setError}
      pdfBuilder={broken?async()=>{throw new Error('Synthetic PDF failure.');}:undefined}/>
    <p role="alert">{error}</p>
    <article ref={paper} className="paper assignment-paper" data-page-margin="25.4" style={{fontFamily:'Arial',fontSize:'11pt'}}>
      <header><h2>Print fixture</h2></header>
      <p>Fictional document content. No company records.</p>
    </article>
  </>;
}
createRoot(document.getElementById('root')!).render(<Fixture/>);