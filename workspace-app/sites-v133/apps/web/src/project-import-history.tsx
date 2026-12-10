import { useEffect, useRef, useState } from 'react';
import { projectWorkbookMime, type ProjectImportHistory, type ProjectImportHistoryView } from '../../../packages/shared/project-import-history';
import { downloadFile } from './download';
import { FormatIcon } from './download-menu';
import { api, Button, DataTable, ErrorBox, PendingButton, Pill } from './ui';

const date=new Intl.DateTimeFormat('id-ID',{timeZone:'Asia/Jakarta',day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'});

export function MasterProjectSettings(){
  const [history,setHistory]=useState<ProjectImportHistoryView>();
  const [error,setError]=useState('');
  const [downloading,setDownloading]=useState('');
  const pending=useRef(false);
  function load(){
    setError('');
    void api<ProjectImportHistoryView>('/projects/import-history').then(setHistory).catch(error=>setError(error.message));
  }
  useEffect(load,[]);
  async function download(entry:ProjectImportHistory){
    if(pending.current)return;
    pending.current=true;setError('');setDownloading(entry.id);
    try{
      const response=await fetch('/api/v1/projects/import-history/'+encodeURIComponent(entry.id));
      if(!response.ok||response.headers.get('Content-Type')!==projectWorkbookMime)throw new Error('File Excel asli tidak dapat diunduh.');
      downloadFile(await response.blob(),entry.name);
    }catch(error){setError((error as Error).message)}
    finally{pending.current=false;setDownloading('')}
  }
  const active=history?.entries.find(entry=>entry.id===history.activeId);
  return <>
    <section className="panel padded" aria-label="Master Project">
      <h2>Master Project</h2>
      <p className="muted">Terbitkan versi baru melalui Impor Excel di modul Proyek. Riwayat dan file asli tersimpan di browser preview ini.</p>
      {error&&<ErrorBox message={error}/>}
      {!history&&(error?<Button className="button" onClick={load}>Coba lagi</Button>:<p role="status">Memuat riwayat unggahan…</p>)}
      {history&&<section aria-label="File aktif">
        <h3>File aktif</h3>
        {active?<><p><strong>{active.name}</strong> · {active.count} proyek</p>
          <p className="muted">{active.uploadedBy} · {date.format(new Date(active.uploadedAt))} WIB</p>
          <PendingButton className="button compact" disabled={Boolean(downloading)&&downloading!==active.id}
            pending={downloading===active.id?'Mengunduh…':undefined} onClick={()=>void download(active)}><FormatIcon format="Excel"/> Unduh Excel asli</PendingButton></>
          :<p className="muted">Belum ada file aktif yang tercatat. File asli dicatat saat unggahan berikutnya diterbitkan.</p>}
      </section>}
    </section>
    {history&&<section className="panel workspace-master" aria-label="Riwayat unggahan">
      <div className="table-heading spaced"><h2>Riwayat unggahan</h2></div>
      <DataTable rows={history.entries} rowKey={entry=>entry.id} empty="Belum ada riwayat unggahan." columns={[
        {id:'file',label:'File',render:entry=><strong>{entry.name}</strong>},
        {id:'user',label:'Pengunggah',render:entry=>entry.uploadedBy},
        {id:'time',label:'Diunggah',render:entry=>date.format(new Date(entry.uploadedAt))+' WIB'},
        {id:'count',label:'Jumlah proyek',render:entry=>entry.count},
        {id:'status',label:'Status',render:entry=><Pill tone={entry.id===history.activeId?'green':'neutral'}>
          {entry.id===history.activeId?'Aktif':entry.kind==='append'?'Tambahan':'Terdahulu'}</Pill>},
        {id:'download',label:'Excel asli',render:entry=><PendingButton className="button compact" disabled={Boolean(downloading)&&downloading!==entry.id}
          pending={downloading===entry.id?'Mengunduh…':undefined} onClick={()=>void download(entry)}><FormatIcon format="Excel"/> Unduh</PendingButton>},
      ]}/>
    </section>}
  </>;
}
