import {Card as UiCard,CardHeader as UiCardHeader,CardContent as UiCardContent} from './restyle-components';
import {useEffect,useId,useRef,useState,type ReactNode} from 'react';
import type {ProjectRow} from '../../../packages/shared/domain';
import {Button,ErrorBox,Pill} from './ui';
import {FieldLabel,TextInput,Textarea} from './form-controls';
import {DateInput} from './date-input';
import {SearchableSelect} from './search-select';
import {DocumentPreview,DocumentReadiness,DocumentWorkspace} from './document-workspace';
import {DocumentPrint} from './document-export';
import {DownloadMenu,type DownloadFormat} from './download-menu';
import {downloadFile} from './download';
import {baDelivery,baFieldErrors,baFirstParty,baIdentity,baReferences,baRows,baSecondParty,baSpecific,baTemplates,blankBaRow,
  type BaDraft,type BaField,type BaKind,type BaRowKind} from './bast-ba-templates';
import {buildBaWord} from './bast-ba-word';
import {buildBaPdf} from './bast-ba-pdf';
import './bast-ba.css';

function BaGroup({title,children}:{title:string;children:ReactNode}){
  return <UiCard layout="existing" className="panel padded bast-edit-group document-field-card"><UiCardHeader as="h3" layout="existing">{title}</UiCardHeader><UiCardContent layout="existing"><div className="field-grid">{children}</div></UiCardContent></UiCard>;
}
const outcomes=['OK','Tidak OK','N/A'];
const formats=['Word','PDF'] as const;
const simpleReferences=new Set<BaKind>(['pemeriksaan-perangkat','instalasi','serah-terima-perangkat']);

export function BastBaEditor({kind,draft,change,projects,userId,canCreate}:{
  kind:BaKind;draft:BaDraft;change:(draft:BaDraft)=>void;projects:ProjectRow[];userId:string;canCreate:boolean;
}){
  const definition=baTemplates[kind];
  const paper=useRef<HTMLDivElement>(null);
  const revision=useRef(0);
  const downloadLock=useRef(false);
  const uid=useId();
  const [ready,setReady]=useState<{draft:BaDraft;blob:Blob}>();
  const [error,setError]=useState('');
  const [downloadBusy,setDownloadBusy]=useState(false);
  const missing=baFieldErrors(kind,draft);
  const documentName=definition.label.replaceAll(' ','-')+(draft.values.DATE?'-'+draft.values.DATE:'');
  const rowKind='rows' in definition?definition.rows:undefined;

  useEffect(()=>{
    let current=true;
    setError('');
    const timer=window.setTimeout(async ()=>{
      try{
        const [blob,{renderAsync}]=await Promise.all([buildBaWord(kind,draft),import('docx-preview')]);
        if(!current)return;
        const pages=document.createElement('div');
        const styles=document.createElement('div');
        await renderAsync(blob,pages,styles,{
          className:'ba-docx',inWrapper:true,breakPages:true,ignoreLastRenderedPageBreak:true,useBase64URL:true,
          renderChanges:false,renderComments:false,renderAltChunks:false,
        });
        if(!current||!paper.current)return;
        paper.current.dataset.baRevision=String(++revision.current);
        paper.current.replaceChildren(styles,pages);
        setReady({draft,blob});
      }catch(error){
        if(current)setError('Dokumen BA belum dapat disiapkan. '+(error as Error).message);
      }
    },180);
    return ()=>{current=false;window.clearTimeout(timer)};
  },[kind,draft]);

  async function download(format:DownloadFormat){
    if(!canCreate||downloadLock.current||!ready||ready.draft!==draft||!paper.current||missing.length)return;
    downloadLock.current=true;
    setDownloadBusy(true);
    setError('');
    try{
      if(format==='Word')downloadFile(ready.blob,documentName+'.docx');
      if(format==='PDF')downloadFile(await buildBaPdf(paper.current,documentName),documentName+'.pdf');
    }catch(error){setError('Unduhan gagal. '+(error as Error).message)}
    finally{downloadLock.current=false;setDownloadBusy(false)}
  }

  function field(key:string,value:string){
    change({...draft,values:{...draft.values,[key]:value}});
  }
  function chooseProject(projectId:string){
    const project=projects.find(candidate=>candidate.id===projectId);
    change({...draft,projectId,values:project?{...draft.values,
      WORK:project.detail.name,CUSTOMER:project.detail.customer,PROVIDER_SIGNER:project.detail.pm,
    }:draft.values});
  }
  function mutateRows(rowType:BaRowKind,id:string,column?:number,value?:string){
    const current=draft.rows[rowType];
    const next=!id?[...current,blankBaRow(rowType)]:column===undefined?current.filter(row=>row.id!==id):
      current.map(row=>row.id===id?{...row,cells:row.cells.map((previous,index)=>index===column?value??'':previous)}:row);
    change({...draft,rows:{...draft.rows,[rowType]:next}});
  }
  const inputs=(fields:BaField[])=>fields.map(([key,label,type,required])=><label key={key} className={type==='textarea'||key==='WORK'?'span-full':undefined}>
    <FieldLabel label={label} required={required}/>
    {type==='date'?<DateInput label={label} value={draft.values[key]??''} aria-required={required||undefined} onValue={value=>field(key,value)}/>:
      type==='textarea'?<Textarea grow="note" value={draft.values[key]??''} aria-required={required||undefined} onChange={event=>field(key,event.target.value)}/>:
      <TextInput value={draft.values[key]??''} aria-required={required||undefined} onChange={event=>field(key,event.target.value)}/>}
  </label>);

  function rows(type:BaRowKind){
    const config=baRows[type];
    const items=draft.rows[type];
    const removeButton=(id:string,index:number)=><Button className="button compact" aria-label={'Hapus baris '+(index+1)}
      onClick={()=>mutateRows(type,id)}>Hapus</Button>;
    return <div className="span-full bast-ba-rows">
      {type==='devices'&&items.length>0?<table className="bast-ba-grid-table" aria-label={config.heading}>
        <thead><tr><th scope="col">No.</th>{config.columns.map(label=><th key={label} scope="col">{label}</th>)}<th scope="col">Aksi</th></tr></thead>
        <tbody>{items.map(({id,cells},index)=><tr key={id}><td>{index+1}</td>{config.columns.map((label,column)=><td key={label}>
          <span className="bast-ba-label-mobile" aria-hidden="true">{label}</span>
          <TextInput aria-label={label+' baris '+(index+1)} inputMode={column===2?'numeric':undefined}
            value={cells[column]} onChange={event=>mutateRows(type,id,column,event.target.value)}/>
        </td>)}<td>{removeButton(id,index)}</td></tr>)}</tbody>
      </table>:items.map(({id,cells},index)=><fieldset className="bast-ba-row" key={id}>
        <legend>{(type==='checks'?'Item uji':type==='shipments'?'Pengiriman':'Kegiatan')+' '+(index+1)}</legend>
        <div className="field-grid">{config.columns.map((label,column)=>{
          const set=(value:string)=>mutateRows(type,id,column,value);
          if(type==='checks'&&column===2)return <fieldset className="bast-ba-results span-full" key={label}><legend>Hasil</legend>
            <div className="heading-actions">{outcomes.map(option=><label key={option}><input data-slot="radio" type="radio"
              name={uid+id} checked={cells[column]===option} onChange={()=>set(option)}/>{option}</label>)}</div>
          </fieldset>;
          return <label key={label}>{label}{type==='shipments'&&column===0?
            <DateInput label={label+' pengiriman '+(index+1)} value={cells[column]} onValue={set}/>:
            <TextInput value={cells[column]} onChange={event=>set(event.target.value)}/>}</label>;
        })}</div>
        {removeButton(id,index)}
      </fieldset>)}
      <div><Button className="button compact" onClick={()=>mutateRows(type,'')}>+ {config.add}</Button></div>
    </div>;
  }

  const readyNow=ready?.draft===draft;
  const editor=canCreate?<section className="no-print bast-editor document-editor-cards" aria-label="Isi dokumen">
    <BaGroup title="Informasi Dokumen">{inputs(baIdentity.slice(1,3))}</BaGroup>
    <BaGroup title="Informasi Proyek">
      {!!projects.length&&<div className="span-full field"><label htmlFor={uid+'-project'}>Proyek</label>
        <SearchableSelect id={uid+'-project'} label="Proyek" value={draft.projectId} emptyLabel="Pilih proyek atau isi pekerjaan manual"
          options={projects.map(project=>({id:project.id,label:project.id+' · '+project.detail.name}))} onChange={chooseProject}/>
      </div>}
      {inputs([baIdentity[0],...baIdentity.slice(3)])}
    </BaGroup>
    <BaGroup title="Pihak Pertama">{inputs(baFirstParty.slice(0,2))}</BaGroup>
    <BaGroup title="Pihak Kedua">{inputs(baSecondParty.slice(0,1))}</BaGroup>
    {kind!=='unit-test-checklist'&&<BaGroup title="Dasar pekerjaan">{inputs(simpleReferences.has(kind)?baReferences.slice(0,4):baReferences)}</BaGroup>}
    {!!definition.fields.length&&<BaGroup title="Isi berita acara">{inputs(definition.fields.map(key=>baSpecific[key]))}</BaGroup>}
    {rowKind&&<BaGroup title={baRows[rowKind].heading}>{rows(rowKind)}</BaGroup>}
    {kind==='unit-test-checklist'&&<>
      <BaGroup title="Pengirim dan penerima">{inputs(baDelivery)}</BaGroup>
      <BaGroup title="Daftar pengiriman">{rows('shipments')}</BaGroup>
    </>}
    <BaGroup title="Penandatanganan">{inputs([...baFirstParty.slice(2),...baSecondParty.slice(1)])}</BaGroup>
    <div id={uid+'-missing'}><DocumentReadiness issues={missing} label="Kesiapan unduh"/></div>
  </section>:<p className="muted">Akses membuat dokumen diperlukan untuk mengisi template ini.</p>;

  return <>
    {error&&<ErrorBox message={error}/>}
    {!readyNow&&!error&&<p className="muted" role="status">Menyiapkan pratinjau…</p>}
    <DocumentWorkspace userId={userId} preview={<DocumentPreview paper={paper} pdfBuilder={buildBaPdf}
      toolbar={<><Pill>Draf</Pill><span className="muted" role="status">{missing.length?missing.length+' hal belum lengkap':'Isian siap'}</span></>}
      actions={canCreate&&<><DocumentPrint paper={paper} name={documentName} onError={setError} disabled={!readyNow||Boolean(missing.length)||downloadBusy} pdfBuilder={buildBaPdf}/><DownloadMenu available={formats} busy={downloadBusy} disabled={!readyNow||Boolean(missing.length)}
        describedBy={missing.length?uid+'-missing':undefined} download={format=>void download(format)}/></>}>
      <div ref={paper} className="ba-document-source"/>
    </DocumentPreview>}>
      {editor}
    </DocumentWorkspace>
  </>;
}
