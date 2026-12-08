import { useRef, useState } from 'react';
import { Button, Dialog, ErrorBox, PendingButton, api } from './ui';

type ArchiveRow={id:string;name:string;code:string};
export function ProjectArchive({close,reload,notify}:{close:()=>void;reload:()=>Promise<void>;notify:(msg:string)=>void}){
  const [entries,setEntries]=useState<ArchiveRow[]>();
  const [busy,setBusy]=useState('');
  const [error,setError]=useState('');
  const started=useRef(false);
  function load(){
    setError('');setBusy('Memuat arsip…');
    void api<ArchiveRow[]>('/projects/archive').then(setEntries).catch(e=>setError(e.message)).finally(()=>setBusy(''));
  }
  // Fetch from the explicit archive control once the dialog has mounted.
  function dialogReady(node:HTMLDivElement|null){if(node&&!started.current){started.current=true;load()}}
  return <Dialog title="Arsip proyek" close={()=>{if(!busy)close()}} restoreFocus>
    <div className="dialog-content fields" ref={dialogReady}>
      <p>Proyek ini disembunyikan dari portofolio. Dokumen dan histori tetap disimpan.</p>
      {error&&<ErrorBox message={error}/>}
      {busy&&<p role="status">{busy}</p>}
      {entries?.length===0&&<p>Arsip kosong.</p>}
      {entries?.map(row=><div className="history-row" key={row.id}>
        <span>{row.code||row.id} · {row.name}</span>
        <PendingButton className="button" disabled={!!busy} onClick={async()=>{
          setBusy('Memulihkan proyek…');setError('');
          try{await api('/projects/'+row.id+'/restore','POST',{});setEntries(items=>items?.filter(p=>p.id!==row.id));await reload();notify('Proyek dipulihkan.')}
          catch(e){setError((e as Error).message)}finally{setBusy('')}
        }}>Pulihkan</PendingButton>
      </div>)}
    </div>
    <div className="dialog-actions"><Button className="button" disabled={!!busy} onClick={close}>Tutup</Button></div>
  </Dialog>;
}
