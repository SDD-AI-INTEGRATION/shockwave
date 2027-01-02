import {DialogContent as UiDialogContent,DialogFooter as UiDialogFooter} from './restyle-components';
import { useEffect, useRef, useState } from 'react';
import { Button, Dialog, ErrorBox, PendingStatus, api } from './ui';

type ArchiveRow={id:string;name:string;code:string};
export function ProjectArchive({close,reload,notify}:{close:()=>void;reload:()=>Promise<void>;notify:(msg:string)=>void}){
  const [entries,setEntries]=useState<ArchiveRow[]>();
  const [busy,setBusy]=useState('Memuat arsip…');
  const [error,setError]=useState('');
  const [attempt,setAttempt]=useState(0);
  const restoring=useRef(false);
  useEffect(()=>{
    let live=true;
    api<{projects:ArchiveRow[]}>('/projects/archive').then(result=>{if(live)setEntries(result.projects)})
      .catch(e=>{if(live)setError(e.message)}).finally(()=>{if(live)setBusy('')});
    return ()=>{live=false};
  },[attempt]);
  async function restore(row:ArchiveRow){
    if(restoring.current||busy)return;
    restoring.current=true;setBusy('Memulihkan proyek…');setError('');
    try{
      await api('/projects/'+encodeURIComponent(row.id)+'/restore','POST');
      setEntries(items=>items?.filter(p=>p.id!==row.id));
      try{await reload();notify('Proyek dipulihkan.')}catch{notify('Proyek dipulihkan. Muat ulang untuk melihat perubahan.')}
    }catch(e){setError((e as Error).message)}finally{restoring.current=false;setBusy('')}
  }
  return <Dialog title="Arsip proyek" close={()=>{if(!busy)close()}} restoreFocus>
    <UiDialogContent className="fields">
      <p>Proyek ini disembunyikan dari daftar operasional. Dokumen dan histori tetap disimpan.</p>
      {error&&<><ErrorBox message={error}/>{!entries&&<Button type="button" disabled={!!busy} onClick={()=>{setError('');setBusy('Memuat arsip…');setAttempt(n=>n+1)}}>Coba lagi</Button>}</>}
      {busy&&<PendingStatus message={busy}/>}
      {entries?.length===0&&<p>Arsip kosong.</p>}
      {entries?.map(row=><div className="history-row" key={row.id}>
        <span>{row.code||row.id} · {row.name}</span>
        <Button type="button" className="button" disabled={!!busy} aria-label={'Pulihkan '+row.name} onClick={()=>void restore(row)}>Pulihkan</Button>
      </div>)}
    </UiDialogContent>
    <UiDialogFooter className=""><Button type="button" className="button" disabled={!!busy} onClick={close}>Tutup</Button></UiDialogFooter>
  </Dialog>;
}
